/**
 * Orchestrates the map: shared state in the state channel, presence, avatar motion, own
 * position sync and the huddle rules. UI components read from it and call its actions.
 */
import { furnish, Layout, type Cell, type Layer } from "./map/layout";
import { createCanvas, readLines, titleLine, writeLines, type CanvasLine, type CanvasRef } from "./slack/canvas";
import { ChimeHuddle } from "./huddle/chime";
import { evaluate, hostOf, quietSpot, type Action, type ActiveHuddle, type ZoneKey } from "./huddle/rules";
import { HuddleTracker } from "./huddle/tracker";
import { clampToMap, rectsOverlap, type Point, type Rect } from "./map/geometry";
import { Motion } from "./map/motion";
import { centerFreeArea } from "./map/placement";
import type { SlackEvent } from "./slack/bridge";
import { SlackApiError, type FreeWilly, type SlackApi, type SlackMessage, type SlackUser } from "./slack/api";
import { serialize, type HuddleTag, type WrittenMessage } from "./state/protocol";
import { areaText, parseArea, Store, validAreaRect, type Area, type RawMessage } from "./state/store";
import {
  JOIN_RETRY_MS,
  KNOCK_RETRY_MS,
  KEY_SYNC_INTERVAL_MS,
  MAP_CANVAS_NOTE,
  MAP_CANVAS_TITLE,
  MAP_SIZE,
  PERSONAL_AREA_SIZE,
  STATE_CHANNEL,
  ZONE_DEBOUNCE_MS,
} from "./shared/constants";

export interface UserInfo {
  id: string;
  name: string;
  color: string;
  image?: HTMLImageElement;
}

const toRaw = (m: SlackMessage): RawMessage | null =>
  m.ts && m.user && typeof m.text === "string" && !m.subtype ? { ts: m.ts, user: m.user, text: m.text } : null;

export class App {
  readonly store = new Store();
  readonly tracker = new HuddleTracker();
  readonly chime: ChimeHuddle;
  readonly presence = new Map<string, "active" | "away">();
  readonly users = new Map<string, UserInfo>();
  /** Full workspace members (no bots, guests or deactivated accounts). */
  readonly members = new Set<string>();
  /** Members we already tried to give a temporary spot. */
  private tempTried = new Set<string>();
  readonly motions = new Map<string, Motion>();
  readonly channelNames = new Map<string, string>();
  readonly locked = new Set<string>();

  stateChannel = "";
  zone: ZoneKey = "none";
  status = "Loading…";
  ready = false;

  private myMapTs?: string;
  private prevGroup = new Set<string>();
  private pendingSync: WrittenMessage | null = null;
  private syncing = false;
  private lastSyncAt = 0;
  private keyboardWalking = false;
  private lastStepAt = 0;
  private pendingAction: { key: string; since: number } | null = null;
  /** Zone the user hung up in; no auto-join until they change zone. */
  private suppressedZone: ZoneKey | null = null;
  private acting = false;
  private actionCooldownUntil = 0;
  private dmWith = new Map<string, string>();
  /** Chime credentials handed to us per channel: by a huddle_invite ring or an accepted knock. */
  private grants = new Map<string, { creds: FreeWilly; roomId?: string; viaInvite: boolean }>();
  /** Channel -> last time we knocked. */
  private knockedAt = new Map<string, number>();
  /** Knocks waiting on a huddle I'm in: channel -> users. */
  private knocks = new Map<string, Set<string>>();
  /** Everyone in my zone at the last rules run. */
  private zoneUsers = new Set<string>();
  /** Huddle tag last written to my MAP message. */
  private sentTag = "";
  private listeners = new Set<() => void>();
  private postPresence: (ids: string[]) => void = () => {};
  private watchFile: (file: string) => void = () => {};

  /** Tiles of the map, shared through a canvas, together with the areas. */
  readonly layout = new Layout();
  private canvas: CanvasRef | undefined;
  /** Whether the canvas was read at least once, so we know which areas exist. */
  private canvasRead = false;
  /** Edits not saved yet, by layer and position; newest wins. */
  private unsaved = new Map<string, Cell>();
  /** The same for areas, null for deleted ones. */
  private unsavedAreas = new Map<string, Rect | null>();
  private savingTiles = false;
  /** Every line with data seen so far, by ID (F007, AREA C0123): what to put back if the canvas is damaged. */
  private rows = new Map<string, string>();
  private readonly backupKey: string;
  private repairedAt = -Infinity;
  private opening: Promise<void> | undefined;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private reloadTimer: ReturnType<typeof setTimeout> | undefined;
  /** Rooms seen without tiles -> since when. */
  private emptyRooms = new Map<string, number>();

  constructor(
    readonly api: SlackApi,
    readonly me: string,
  ) {
    this.backupKey = `vs-map-${api.teamId}`;
    for (const l of (localStorage.getItem(this.backupKey) ?? "").split("\n")) {
      const id = lineId(l);
      if (id) this.rows.set(id, l);
    }
    this.chime = new ChimeHuddle(api, me);
    this.chime.onChange(() => this.emit());
  }

  onChange(fn: () => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    for (const fn of this.listeners) fn();
  }

  private setStatus(s: string) {
    this.status = s;
    this.emit();
  }

  get myMotion(): Motion | undefined {
    return this.motions.get(this.me);
  }

  // ---------------------------------------------------------------- startup

  async start(postPresence: (ids: string[]) => void, watchFile: (file: string) => void) {
    this.postPresence = postPresence;
    this.watchFile = watchFile;
    this.setStatus("Finding #" + STATE_CHANNEL + "…");
    await this.bootstrapChannel();

    this.setStatus("Loading map…");
    const history = await this.api.history(this.stateChannel);
    this.store.load(history.map(toRaw).filter((m): m is RawMessage => m !== null));
    for (const p of this.store.positions.values()) this.motions.set(p.user, new Motion(p.target ?? p.pos, p.facing));

    await this.loadMembers().catch((e) => console.warn("[virtual-space] users.list failed", e));
    this.showAreas(); // from this browser's copy, in case the canvas can't be read
    // The map still works without its canvas, so a problem here doesn't stop it.
    await this.openLayout().catch((e) => console.warn("[virtual-space] opening the map's canvas", e));
    await this.ensureOwnState();
    this.store.onChange(() => this.onStoreChange());
    this.onStoreChange();
    await this.refreshHuddles();

    setInterval(() => this.tick(performance.now()), 50);
    setInterval(() => void this.refreshHuddles().catch(() => {}), 60_000);
    setInterval(() => void this.ensureAreas(), 5_000);
    setInterval(() => void this.loadMembers().catch(() => {}), 10 * 60_000);
    setInterval(() => void this.furnishRooms().catch((e) => console.warn("[virtual-space] new rooms", e)), 5_000);
    // In case a realtime event got lost.
    setInterval(() => this.queueReload(0), 60_000);

    this.ready = true;
    this.setStatus("");
  }

  /** The state channel is the only channel the map needs. */
  private async bootstrapChannel() {
    const state = (await this.api.findChannel(STATE_CHANNEL)) ?? (await this.api.createChannel(STATE_CHANNEL));
    if (!state.is_member) await this.api.joinChannel(state.id).catch(() => {});
    this.stateChannel = state.id;
  }

  /** Own area and MAP message, created on first use. */
  private async ensureOwnState() {
    this.ensureOwnArea();
    const area = this.store.areas.find((a) => a.key === this.me);

    const maps = this.store.ownMessages(this.me, "map");
    this.myMapTs = maps[0]?.raw.ts;
    for (const extra of maps.slice(1)) await this.api.deleteMessage(this.stateChannel, extra.raw.ts).catch(() => {});

    const known = this.store.positions.get(this.me);
    const start = known ? (known.target ?? known.pos) : areaCenter(area?.rect);
    this.motions.set(this.me, new Motion(start, known?.facing));
    if (!known || known.temp || known.moved) await this.syncNow({ kind: "map", pos: start });
  }

  private ensureOwnArea() {
    if (!this.canvasRead || this.store.areas.some((a) => a.key === this.me)) return;
    const rect = centerFreeArea(this.store.areas.map((a) => a.rect));
    if (!rect) throw new Error("The map is full");
    this.setArea(this.me, rect);
  }

  private async postState(text: string): Promise<string> {
    const m = await this.api.postMessage(this.stateChannel, text);
    this.store.upsert({ ts: m.ts, user: this.me, text });
    return m.ts;
  }

  // ---------------------------------------------------------------- realtime

  handle(e: SlackEvent) {
    switch (e.type) {
      case "hello":
        if (typeof e.region === "string") this.api.region = e.region;
        return;
      case "presence_change": {
        const users = Array.isArray(e.users) ? (e.users as string[]) : typeof e.user === "string" ? [e.user] : [];
        for (const u of users) this.presence.set(u, e.presence === "active" ? "active" : "away");
        this.emit();
        return;
      }
      case "document_update":
      case "file_deleted":
        if (e.file_id === this.canvas?.file) this.queueReload();
        return;
      case "message":
        if (e.channel !== this.stateChannel) return;
        if (e.subtype === "message_changed") {
          const raw = toRaw(e.message as SlackMessage);
          if (raw) this.store.upsert(raw);
        } else if (e.subtype === "message_deleted") {
          if (typeof e.deleted_ts === "string") this.store.remove(e.deleted_ts);
        } else {
          const raw = toRaw(e as unknown as SlackMessage);
          if (raw) this.store.upsert(raw);
        }
        return;
      case "huddle_invite": {
        // A ring (DM huddle start or invite) carries our Chime credentials. The rules decide
        // whether to use them; normal Slack rings stay for the user to answer.
        const fw = e.free_willy as FreeWilly | undefined;
        if (typeof e.channel_id === "string" && fw) {
          this.grants.set(e.channel_id, { creds: fw, roomId: e.call_id as string, viaInvite: true });
          this.actionCooldownUntil = 0;
        }
        return;
      }
      case "huddle_invite_cancel":
        if (typeof e.channel_id === "string" && this.grants.get(e.channel_id)?.viaInvite) this.grants.delete(e.channel_id);
        return;
      case "room_update": {
        const channel = e.channel_id as string | undefined;
        const knocking = (e.knocking_users as string[] | undefined) ?? [];
        if (!channel) return;
        if (e.knock_status === "accepted" && e.free_willy && knocking.includes(this.me)) {
          this.grants.set(channel, { creds: e.free_willy as FreeWilly, viaInvite: false });
          this.actionCooldownUntil = 0;
        } else if (channel === this.chime.channel) {
          this.knocks.set(channel, new Set(knocking.filter((u) => u !== this.me)));
        }
        return;
      }
      default:
        this.tracker.handle(e);
    }
  }

  private onStoreChange() {
    const now = performance.now();
    for (const p of this.store.positions.values()) {
      if (p.user === this.me) continue;
      const motion = this.motions.get(p.user);
      if (!motion) this.motions.set(p.user, new Motion(p.target ?? p.pos, p.facing));
      else {
        motion.walkTo(p.target ?? p.pos, now, undefined, this.layout.blocked);
        motion.faceOnArrival(p.facing);
      }
    }
    if (this.store.canvas && this.store.canvas.file !== this.canvas?.file) {
      void this.openLayout().catch((e) => console.warn("[virtual-space] opening the map's canvas", e));
    }
    const ids = [...this.store.positions.keys()];
    this.postPresence([...new Set([...ids, ...this.members])]);
    void this.loadUsers(ids);
    void this.loadChannelAreas();
    this.emit();
  }

  private loadingUsers = new Set<string>();
  private async loadUsers(ids: string[]) {
    const missing = ids.filter((id) => !this.users.has(id) && !this.loadingUsers.has(id));
    if (missing.length === 0) return;
    for (const id of missing) this.loadingUsers.add(id);
    try {
      for (const u of await this.api.usersInfo(missing)) this.addUser(u);
      this.emit();
    } finally {
      for (const id of missing) this.loadingUsers.delete(id);
    }
  }

  private addUser(u: SlackUser) {
    const info: UserInfo = {
      id: u.id,
      name: u.profile?.display_name || u.real_name || u.name,
      color: `#${u.color ?? "888888"}`,
    };
    const src = avatarUrl(u.profile);
    if (src) {
      const img = new Image();
      img.src = src;
      img.onload = () => {
        info.image = img;
        this.emit();
      };
    }
    this.users.set(u.id, info);
  }

  private async loadMembers() {
    const all = await this.api.usersList();
    this.members.clear();
    for (const u of all) {
      if (u.deleted || u.is_bot || u.is_app_user || u.is_restricted || u.is_ultra_restricted || u.id === "USLACKBOT") continue;
      this.members.add(u.id);
      if (!this.users.has(u.id)) this.addUser(u);
    }
    this.postPresence([...new Set([...this.store.positions.keys(), ...this.members])]);
    this.emit();
  }

  private ensuringAreas = false;
  /** Picks one client for shared chores: the lowest user ID among online map users. */
  private isLeader(): boolean {
    const mapUsers = [...this.store.positions.values()].filter((p) => !p.temp && this.isOnline(p.user)).map((p) => p.user);
    return mapUsers.sort()[0] === this.me;
  }

  /**
   * Shared chores of one client, the lowest user ID among online map users:
   * - Online members who never ran the map get an area and a temporary position (TMPMAP), so they
   *   show up.
   * - Areas that the canvas doesn't have as they are shown get saved there, such as those that older
   *   versions kept in messages.
   */
  private async ensureAreas() {
    if (!this.ready || !this.canvasRead || this.ensuringAreas) return;
    this.ensuringAreas = true;
    try {
      this.ensureOwnArea();
      if (!this.isLeader()) return;
      const unsaved = () => this.store.areas.filter((a) => a.unsaved);
      if (unsaved().length > 0) {
        await this.openLayout(); // someone may have saved them by now
        for (const a of unsaved()) this.setArea(a.key, a.rect);
      }
      for (const p of [...this.store.positions.values()]) {
        if (p.temp && p.moved) await this.postState(serialize({ kind: "tmpmap", user: p.user, pos: p.pos }));
      }
      for (const u of this.members) {
        if (u === this.me || !this.isOnline(u) || this.store.positions.has(u) || this.tempTried.has(u)) continue;
        this.tempTried.add(u);
        const existing = this.store.areas.find((a) => a.key === u);
        const rect = existing?.rect ?? centerFreeArea(this.store.areas.map((a) => a.rect));
        if (!rect) return;
        if (!existing) this.setArea(u, rect);
        await this.postState(serialize({ kind: "tmpmap", user: u, pos: areaCenter(rect) }));
      }
    } catch (e) {
      console.warn("[virtual-space] areas", e);
    } finally {
      this.ensuringAreas = false;
    }
  }

  private async loadChannelAreas() {
    const ids = this.store.areas.filter((a) => a.kind === "channel" && !this.channelNames.has(a.key)).map((a) => a.key);
    if (ids.length === 0) return;
    for (const id of ids) this.channelNames.set(id, id); // placeholder, avoids refetching
    for (const c of await this.api.channelInfo(ids).catch(() => [])) {
      this.channelNames.set(c.id, c.name);
      if (c.is_private && !c.is_member) this.locked.add(c.id);
      else this.locked.delete(c.id);
    }
    this.emit();
  }

  private async refreshHuddles() {
    const channels = this.store.areas.filter((a) => a.kind === "channel").map((a) => a.key);
    this.tracker.load(await this.api.huddlesInfo(channels));
  }

  // ---------------------------------------------------------------- queries

  isOnline(user: string) {
    return user === this.me || this.presence.get(user) === "active";
  }

  /** Online users and their current tiles. */
  onlinePositions(): Map<string, Point> {
    const out = new Map<string, Point>();
    for (const [u, m] of this.motions) if (this.isOnline(u)) out.set(u, m.tile);
    return out;
  }

  /**
   * Where online users are headed, for the huddle rules: walking through an area on the way
   * somewhere else doesn't count. Others' MAP messages carry only where they are going; mine is
   * my walk's destination.
   */
  private destinations(): Map<string, Point> {
    const out = new Map<string, Point>();
    for (const p of this.store.positions.values()) if (this.isOnline(p.user)) out.set(p.user, p.target ?? p.pos);
    const me = this.myMotion;
    if (me) out.set(this.me, me.destination);
    return out;
  }

  /** People without the extension: placed by others with a TMPMAP. */
  private passiveUsers(): Set<string> {
    return new Set([...this.store.positions.values()].filter((p) => p.temp).map((p) => p.user));
  }

  /** My huddle state as written in my MAP message. */
  private myTag(): HuddleTag | undefined {
    if (this.chime.channel) return { channel: this.chime.channel };
    return this.tracker.huddleOf(this.me) ? "busy" : undefined;
  }

  /**
   * Active huddles we know of: the ones Slack shows us (channels we're in, our DMs) plus the ones
   * map users announce in their MAP messages (DM huddles we can't see).
   */
  knownHuddles(): Map<string, ActiveHuddle> {
    const out = new Map<string, ActiveHuddle>();
    const add = (channel: string, user: string) => {
      const h = out.get(channel) ?? { channel, participants: [] };
      if (!h.participants.includes(user)) h.participants.push(user);
      out.set(channel, h);
    };
    for (const h of this.tracker.active().values()) for (const u of h.participants) add(h.channel, u);
    for (const p of this.store.positions.values()) {
      if (p.user === this.me || !this.isOnline(p.user)) continue;
      if (p.huddle && p.huddle !== "busy") add(p.huddle.channel, p.user);
    }
    if (this.chime.channel) add(this.chime.channel, this.me);
    return out;
  }

  /** Users in a huddle started outside the map. */
  busyUsers(): Set<string> {
    const busy = new Set<string>();
    for (const p of this.store.positions.values()) if (p.huddle === "busy" && p.user !== this.me) busy.add(p.user);
    return busy;
  }

  /**
   * Meetings with people on the map, for grouping the people list: each known huddle with its
   * map users, labelled by where they are (channel area, someone's desk), and one group for
   * people in a Slack huddle outside the map.
   */
  meetings(): { key: string; label: string; users: string[] }[] {
    const onMap = (u: string) => this.store.positions.has(u) && this.isOnline(u);
    const out: { key: string; label: string; users: string[] }[] = [];
    const placed = new Set<string>();
    for (const h of this.knownHuddles().values()) {
      const users = h.participants.filter((u) => onMap(u) && !placed.has(u));
      if (users.length === 0) continue;
      for (const u of users) placed.add(u);
      out.push({ key: h.channel, label: this.meetingLabel(h.channel, users), users });
    }
    const busy = [...this.busyUsers()].filter((u) => onMap(u) && !placed.has(u));
    if (busy.length > 0) out.push({ key: "busy", label: "Slack huddle", users: busy });
    return out;
  }

  private meetingLabel(channel: string, users: string[]): string {
    const area = this.store.areas.find((a) => a.key === channel);
    if (area) return this.areaName(area);
    for (const u of users) {
      const tile = this.motions.get(u)?.tile;
      const at = tile && this.store.areaAt(tile);
      if (at) return at.kind === "user" ? `${this.areaName(at)}'s desk` : this.areaName(at);
    }
    return "Meeting";
  }

  private async dmChannel(user: string): Promise<string> {
    let dm = this.dmWith.get(user);
    if (!dm) {
      dm = await this.api.openDm(user);
      this.dmWith.set(user, dm);
    }
    return dm;
  }

  /** Wave: a 👋 in our DM, so Slack notifies them whether or not they run the map. */
  async wave(user: string) {
    await this.api.postMessage(await this.dmChannel(user), "👋");
  }

  /**
   * Open our DM in Slack. Slack's router follows the browser history, so push the DM's URL and
   * announce it with popstate; the map closes since Slack leaves Activity.
   */
  async openDmInSlack(user: string) {
    const dm = await this.dmChannel(user);
    history.pushState(null, "", `/client/${this.api.teamId}/${dm}`);
    dispatchEvent(new PopStateEvent("popstate", { state: null }));
  }

  /** People in a huddle inside an area, for the map's huddle indicator. */
  huddleCountIn(a: Area): number {
    const huddles = this.knownHuddles();
    if (a.kind === "channel") return huddles.get(a.key)?.participants.length ?? 0;
    let n = 0;
    for (const [u, pos] of this.onlinePositions()) {
      const inside = pos.x >= a.rect.x && pos.y >= a.rect.y && pos.x < a.rect.x + a.rect.w && pos.y < a.rect.y + a.rect.h;
      if (inside && [...huddles.values()].some((h) => h.participants.includes(u))) n++;
    }
    return n;
  }

  areaName(a: Area): string {
    if (a.kind === "channel") return `#${this.channelNames.get(a.key) ?? a.key}`;
    return this.users.get(a.key)?.name ?? a.key;
  }

  /** Can `rect` be placed for `key` without overlapping other areas? */
  canPlace(key: string, kind: Area["kind"], rect: Rect): boolean {
    return validAreaRect(kind, rect) && !this.store.areas.some((a) => a.key !== key && rectsOverlap(a.rect, rect));
  }

  // ---------------------------------------------------------------- movement

  walkTo(goal: Point) {
    const m = this.myMotion;
    if (!m) return;
    goal = this.layout.nearestFree(clampToMap(goal));
    this.keyboardWalking = false;
    m.walkTo(goal, performance.now(), Infinity, this.layout.blocked);
    // Others see a jump to the destination and animate the walk themselves.
    this.queueSync({ kind: "map", pos: m.destination, facing: m.finalFacing });
  }

  step(dx: number, dy: number) {
    const m = this.myMotion;
    if (!m) return;
    const now = performance.now();
    m.update(now);
    if (m.moving) {
      // One step at a time. Keys override a click walk.
      if (!this.keyboardWalking) m.stop();
      this.keyboardWalking = true;
      return;
    }
    const { facing } = m;
    const wait = m.turn(dx, dy, now);
    if (m.facing !== facing) {
      // Sent to others like a step.
      this.keyboardWalking = true;
      this.lastStepAt = now;
    }
    if (wait) return;
    const next = this.freeStep(m.tile, dx, dy);
    if (!next) return;
    m.step(next, now);
    this.keyboardWalking = true;
    this.lastStepAt = now;
  }

  /** Where a key press leads: slides along walls and furniture, null if there is no way. */
  private freeStep(from: Point, dx: number, dy: number): Point | null {
    const free = (x: number, y: number) => !this.layout.blocked({ x: from.x + x, y: from.y + y });
    if (free(dx, dy) && (!dx || !dy || (free(dx, 0) && free(0, dy)))) return { x: from.x + dx, y: from.y + dy };
    if (dx && dy && free(dx, 0)) return { x: from.x + dx, y: from.y };
    if (dx && dy && free(0, dy)) return { x: from.x, y: from.y + dy };
    return null;
  }

  private queueSync(msg: WrittenMessage) {
    this.pendingSync = msg;
    void this.flushSync();
  }

  private async syncNow(msg: WrittenMessage) {
    this.pendingSync = msg;
    await this.flushSync();
  }

  private async flushSync() {
    if (this.syncing || !this.pendingSync) return;
    this.syncing = true;
    const msg = this.pendingSync;
    this.pendingSync = null;
    const tag = this.myTag();
    const text = serialize(msg.kind === "map" ? { ...msg, huddle: tag } : msg);
    this.sentTag = tagKey(tag);
    try {
      if (this.myMapTs) {
        try {
          await this.api.updateMessage(this.stateChannel, this.myMapTs, text);
          this.store.upsert({ ts: this.myMapTs, user: this.me, text });
        } catch (e) {
          if (!(e instanceof SlackApiError && e.code === "message_not_found")) throw e;
          this.myMapTs = undefined;
        }
      }
      if (!this.myMapTs) this.myMapTs = await this.postState(text);
      this.lastSyncAt = performance.now();
    } catch (e) {
      this.setStatus(`Position sync failed: ${(e as Error).message}`);
    } finally {
      this.syncing = false;
    }
    if (this.pendingSync) void this.flushSync();
  }

  // ---------------------------------------------------------------- loop

  private tick(now: number) {
    for (const m of this.motions.values()) m.update(now);

    const me = this.myMotion;
    if (me && this.keyboardWalking) {
      const idle = !me.moving && now - this.lastStepAt > 300;
      if (idle) {
        this.keyboardWalking = false;
        this.queueSync({ kind: "map", pos: me.tile, facing: me.facing });
      } else if (now - this.lastSyncAt > KEY_SYNC_INTERVAL_MS && !this.syncing) {
        this.lastSyncAt = now;
        this.queueSync({ kind: "map", pos: me.tile, facing: me.facing });
      }
    }

    // A wall or some furniture was put where I stand: step out of it.
    if (me && !me.moving && this.layout.blocked(me.tile)) this.walkTo(me.tile);

    // Announce huddle changes (joined, left, busy in a normal Slack huddle).
    if (me && !this.syncing && tagKey(this.myTag()) !== this.sentTag) {
      this.queueSync({ kind: "map", pos: me.destination, facing: me.finalFacing });
    }

    this.runRules(now);
  }

  private runRules(now: number) {
    if (this.acting || now < this.actionCooldownUntil) return;
    const inHuddle = this.tracker.huddleOf(this.me);
    const current = this.chime.channel
      ? { channel: this.chime.channel, managed: true }
      : inHuddle
        ? { channel: inHuddle, managed: false }
        : null;

    const res = evaluate({
      me: this.me,
      positions: this.destinations(),
      areas: this.store.areas,
      huddles: this.knownHuddles(),
      busy: this.busyUsers(),
      current,
      prevGroup: this.prevGroup,
      locked: this.locked,
      passive: this.passiveUsers(),
    });
    this.prevGroup = res.group;
    this.zoneUsers = res.users;
    void this.approveKnocks();
    if (res.zone !== this.zone) {
      this.zone = res.zone;
      this.suppressedZone = null;
      this.emit();
    }
    if (res.zone === this.suppressedZone && (res.action.type === "join" || res.action.type === "start-dm")) return;
    // Act on arrival only: nothing starts or ends while I'm still walking.
    if (this.myMotion?.moving) {
      this.pendingAction = null;
      return;
    }

    if (res.action.type === "none") {
      this.pendingAction = null;
      return;
    }
    const key = JSON.stringify(res.action);
    if (this.pendingAction?.key !== key) {
      this.pendingAction = { key, since: now };
      return;
    }
    if (now - this.pendingAction.since < ZONE_DEBOUNCE_MS) return;
    this.pendingAction = null;
    void this.act(res.action);
  }

  private async act(action: Action) {
    this.acting = true;
    try {
      switch (action.type) {
        case "join":
          await this.join(action.channel);
          break;
        case "start-dm": {
          const dm = await this.dmChannel(action.with);
          await this.chime.join(dm); // rings the DM partner; their extension joins
          break;
        }
        case "leave":
          await this.chime.leave();
          break;
      }
    } catch (e) {
      this.actionCooldownUntil = performance.now() + 5000;
      this.setStatus(`Huddle ${action.type} failed: ${(e as Error).message}`);
    } finally {
      this.acting = false;
    }
  }

  /**
   * Join a channel's huddle: with credentials we were handed (ring or accepted knock), else
   * rooms.join (works for channels and DMs we're in), else knock and wait for the host.
   */
  private async join(channel: string) {
    const grant = this.grants.get(channel);
    if (grant) {
      this.grants.delete(channel);
      if (grant.viaInvite && grant.roomId) await this.api.answerInvite(channel, grant.roomId, "joining_soon").catch(() => {});
      await this.chime.join(channel, grant.creds);
      return;
    }
    try {
      await this.chime.join(channel);
    } catch (e) {
      if (channel.startsWith("C") && !(e instanceof SlackApiError)) throw e;
      this.actionCooldownUntil = performance.now() + JOIN_RETRY_MS;
      const last = this.knockedAt.get(channel) ?? -Infinity;
      if (performance.now() - last > KNOCK_RETRY_MS) {
        this.knockedAt.set(channel, performance.now());
        console.info("[virtual-space] knocking on", channel, (e as Error).message);
        await this.api.knock(channel);
      }
    }
  }

  /** As the huddle's host, let in knockers who stand in my zone. Other knocks are left to Slack's UI. */
  private approving = false;
  private async approveKnocks() {
    const channel = this.chime.channel;
    const waiting = channel ? this.knocks.get(channel) : undefined;
    if (!channel || !waiting?.size || this.approving) return;
    const huddle = this.knownHuddles().get(channel);
    const roomId = this.tracker.huddles.get(channel)?.roomId;
    if (!huddle || !roomId || hostOf(huddle.participants, this.passiveUsers()) !== this.me) return;
    this.approving = true;
    try {
      for (const u of [...waiting]) {
        if (!this.zoneUsers.has(u)) continue;
        waiting.delete(u);
        await this.api.answerKnock(roomId, u, true).catch((e) => console.warn("[virtual-space] knock approval failed", e));
      }
    } finally {
      this.approving = false;
    }
  }

  /**
   * Hang-up button: leave, and walk to my desk if nobody else is there, else to the nearest
   * empty spot, so the rules don't pull me back in. If I end up staying in this zone anyway, no
   * auto-join until I change zone.
   */
  async hangUp() {
    this.suppressedZone = this.zone;
    const me = this.myMotion;
    if (me) {
      const others = [...this.destinations()].filter(([u]) => u !== this.me).map(([, p]) => p);
      const desk = this.store.areas.find((a) => a.key === this.me);
      this.walkTo(quietSpot(desk, me.destination, others, this.store.areas));
    }
    await this.chime.leave();
  }

  // ---------------------------------------------------------------- editing

  /** Create, move or (rect = null) delete an area. Its tiles go along. */
  async saveArea(key: string, rect: Rect | null, channelName?: string) {
    const old = this.store.areas.find((a) => a.key === key);
    const kind = key === this.me || old?.kind === "user" ? "user" : "channel";
    if (rect && !this.canPlace(key, kind, rect)) throw new Error("That spot is taken or the size isn't allowed");
    if (channelName) this.channelNames.set(key, channelName);
    this.setArea(key, rect);
    if (old) this.editTiles(this.layout.moveRoom(old.rect, rect));
    if (kind === "channel") {
      if (rect) void this.refreshHuddles();
      return;
    }
    // People who haven't run the map move with their area.
    const pos = this.store.positions.get(key);
    if (!old || !rect || !pos?.temp) return;
    const next = { x: pos.pos.x + rect.x - old.rect.x, y: pos.pos.y + rect.y - old.rect.y };
    await this.postState(serialize({ kind: "tmpmap", user: key, pos: clampToMap(next) }));
    for (const ts of this.store.supersededTempTs(this.me, key)) {
      await this.api.deleteMessage(this.stateChannel, ts).catch(() => {});
      this.store.remove(ts);
    }
  }

  /** Shows an area right away and saves it shortly after, in the same write as its tiles. */
  private setArea(key: string, rect: Rect | null) {
    if (!this.canvasRead) throw new Error("The map's canvas can't be read right now");
    this.unsavedAreas.set(key, rect);
    this.showAreas();
    this.queueSave();
  }

  private showAreas() {
    const saved = new Map<string, Rect | null>();
    for (const line of this.rows.values()) {
      const a = parseArea(line);
      if (a) saved.set(a.key, a.rect);
    }
    this.store.setAreas(new Map([...saved, ...this.unsavedAreas]));
  }

  // ---------------------------------------------------------------- tiles

  /** Opens the map's canvas, creating it the first time anyone needs it. */
  private openLayout(): Promise<void> {
    // One at a time, or two could each create a canvas.
    return (this.opening ??= this.readLayout().finally(() => (this.opening = undefined)));
  }

  private async readLayout() {
    if (!this.store.canvas) await this.newCanvas();
    else if (await this.canvasIsGone()) await this.newCanvas(this.store.canvas.file);
    this.canvas = this.store.canvas!;
    this.watchFile(this.canvas.file);
    await this.repair(this.takeLines(await readLines(this.api, this.canvas)));
    this.emit();
  }

  /** Creates the canvas, with the rows I know if it replaces a deleted one. */
  private async newCanvas(replaces?: string) {
    const canvas = await createCanvas(this.api, MAP_CANVAS_TITLE, [...NOTE_LINES, ...[...this.rows.values()].map(rowLine)]);
    await this.postState(serialize({ kind: "canvas", canvas, replaces }));
  }

  /**
   * Whether the canvas was deleted and it is on me to replace it. Slack may answer "not found" both
   * for deleted files and for ones I can't see, so that only counts for whoever created it.
   */
  private async canvasIsGone(): Promise<boolean> {
    try {
      const { file } = await this.api.call<{ file: { mode?: string } }>("files.info", { file: this.store.canvas!.file });
      return file.mode === "tombstone" && this.isLeader();
    } catch (e) {
      const code = e instanceof SlackApiError ? e.code : "";
      if (code === "file_deleted") return this.isLeader() || this.store.canvasAuthor === this.me;
      return code === "file_not_found" && this.store.canvasAuthor === this.me;
    }
  }

  /**
   * Shows the canvas's rows and areas. The map never removes a line, so one I knew that is gone or unreadable
   * was damaged by someone editing the canvas by hand: keep mine. Returns the lines to put back.
   */
  private takeLines(lines: string[]): CanvasLine[] {
    const found = new Map(lines.flatMap((l) => (lineId(l) ? [[lineId(l)!, l.trim()] as const] : [])));
    const lost = [...this.rows].filter(([id]) => !found.has(id)).map(([, l]) => rowLine(l));
    this.rows = new Map([...this.rows, ...found]);
    this.backUp();
    this.layout.load([...this.rows.values()]);
    this.layout.set([...this.unsaved.values()]);
    this.canvasRead = true;
    this.showAreas();
    const present = new Set(lines.map((l) => l.trim()));
    const noted = MAP_CANVAS_NOTE.every((l) => present.has(l));
    return noted ? lost : [titleLine(MAP_CANVAS_TITLE), ...NOTE_LINES, ...lost];
  }

  private async repair(lines: CanvasLine[]) {
    const now = performance.now();
    // Not more often, as each write makes everyone read the canvas again.
    if (lines.length === 0 || now - this.repairedAt < 30_000) return;
    this.repairedAt = now;
    await writeLines(this.api, this.canvas!, MAP_CANVAS_TITLE, lines);
  }

  /** Keeps the rows in this browser, in case the canvas is damaged or deleted while nobody is on the map. */
  private backUp() {
    try {
      localStorage.setItem(this.backupKey, [...this.rows.values()].join("\n"));
    } catch {
      // No space left: the other clients have one.
    }
  }

  private queueReload(delay = 400) {
    clearTimeout(this.reloadTimer);
    this.reloadTimer = setTimeout(() => {
      if (!this.canvas || this.savingTiles) return; // saving reads it too
      void this.openLayout().catch((e) => console.warn("[virtual-space] reading tiles", e));
    }, delay);
  }

  /** Shows tile changes right away and saves them shortly after. */
  editTiles(cells: Cell[]) {
    if (cells.length === 0 || !this.canvas) return;
    this.layout.set(cells);
    for (const c of cells) this.unsaved.set(`${c.layer}:${c.x},${c.y}`, c);
    this.queueSave();
  }

  private queueSave() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.save(), 600);
  }

  /**
   * A save replaces whole rows. Reading them first keeps what others changed in the same rows,
   * except in the second or so between our read and our write.
   */
  private async save() {
    if (this.savingTiles || !this.canvas || this.unsaved.size + this.unsavedAreas.size === 0) return;
    this.savingTiles = true;
    const saving = new Map(this.unsaved);
    const savingAreas = new Map(this.unsavedAreas);
    let retry = 0;
    try {
      const repairs = this.takeLines(await readLines(this.api, this.canvas));
      const changed = [...new Set([...saving.values()].map((c) => `${c.layer}:${c.y}`))].map((r) => {
        const [layer, y] = r.split(":") as [Layer, string];
        return this.layout.row(layer, +y);
      });
      changed.push(...[...savingAreas].map(([key, rect]) => areaText(key, rect)));
      // The changed rows go last: they count if a row is in both.
      const lines = new Map([...repairs, ...changed.map(rowLine)].map((l) => [l.key, l]));
      await writeLines(this.api, this.canvas, MAP_CANVAS_TITLE, [...lines.values()]);
      for (const l of changed) this.rows.set(lineId(l)!, l);
      this.backUp();
      for (const [k, c] of saving) if (this.unsaved.get(k) === c) this.unsaved.delete(k);
      for (const [k, r] of savingAreas) if (this.unsavedAreas.get(k) === r) this.unsavedAreas.delete(k);
    } catch (e) {
      retry = 5000;
      this.setStatus(`Saving the map failed, trying again: ${(e as Error).message}`);
    } finally {
      this.savingTiles = false;
    }
    if (!retry && this.status.startsWith("Saving the map failed")) this.setStatus("");
    if (this.unsaved.size + this.unsavedAreas.size > 0) this.saveTimer = setTimeout(() => void this.save(), retry || 600);
  }

  /**
   * Rooms without any tiles get a random design. One client does it, as with temporary users. It
   * waits a bit first, as right after loading it doesn't know yet who else is online.
   */
  private async furnishRooms() {
    if (!this.ready || !this.canvas || this.savingTiles || this.unsaved.size > 0 || !this.isLeader()) return;
    const now = performance.now();
    const empty = this.store.areas.filter((a) => !a.unsaved && this.layout.isEmpty(a.rect));
    const key = (a: Area) => `${a.key} ${a.rect.x},${a.rect.y},${a.rect.w},${a.rect.h}`;
    this.emptyRooms = new Map(empty.map((a) => [key(a), this.emptyRooms.get(key(a)) ?? now]));
    const due = empty.filter((a) => now - this.emptyRooms.get(key(a))! > 9_000);
    if (due.length === 0) return;
    await this.openLayout();
    this.editTiles(due.filter((a) => this.layout.isEmpty(a.rect)).flatMap((a) => furnish(a.rect)));
  }

  // ---------------------------------------------------------------- tileset and avatars

  /** Changes the tileset of the whole workspace. null goes back to the default one. */
  async shareTileset(zip: File | null) {
    const file = zip && (await this.api.uploadFile(this.stateChannel, zip, zip.name));
    await this.postState(serialize({ kind: "tileset", file }));
    for (const old of this.store.ownMessages(this.me, "tileset").slice(1)) {
      await this.api.deleteMessage(this.stateChannel, old.raw.ts).catch(() => {});
      this.store.remove(old.raw.ts);
    }
  }

  /** Avatar number. People who haven't picked one get one from their user ID. */
  avatarOf(user: string): number {
    const picked = this.store.avatars.get(user);
    if (picked !== undefined) return picked;
    let hash = 0;
    for (const c of user) hash = (hash * 31 + c.charCodeAt(0)) % 9973;
    return hash;
  }

  async setAvatar(avatar: number) {
    const text = serialize({ kind: "avatar", avatar });
    const ts = this.store.ownMessages(this.me, "avatar")[0]?.raw.ts;
    if (!ts) return void (await this.postState(text));
    await this.api.updateMessage(this.stateChannel, ts, text);
    this.store.upsert({ ts, user: this.me, text });
  }

}

/** Which row or area a line of the canvas holds, or null if it isn't a valid one. */
function lineId(line: string): string | null {
  const area = parseArea(line);
  return area ? `AREA ${area.key}` : Layout.rowId(line);
}

/** Where a line goes in the canvas: areas, then floors, then objects, each from top to bottom. */
function rowLine(text: string): CanvasLine {
  const area = parseArea(text);
  if (area) {
    // Slack IDs are numbers in base 36. The 1 keeps leading zeros; the result is far above the rows' keys.
    const key = [...area.key].reduce((n, c) => n * 36n + BigInt(parseInt(c, 36)), 1n).toString(16);
    return { key, order: "ac" + [...key].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join(""), text };
  }
  const floor = text[0] === "F";
  const y = +text.slice(1, 4);
  return {
    key: (floor ? "f" : "0") + y.toString(16).padStart(3, "0"),
    order: (floor ? "b" : "c") + String.fromCharCode(97 + Math.floor(y / 26)) + String.fromCharCode(97 + (y % 26)),
    text,
  };
}

/** Between the title and the rows. */
const NOTE_LINES: CanvasLine[] = MAP_CANVAS_NOTE.map((text, i) => ({ key: `e${i}`, order: `ab${String.fromCharCode(97 + i)}`, text }));

/** edgeapi users/info only returns image_original; Slack serves sized copies next to it. */
function avatarUrl(p?: { image_72?: string; image_48?: string; image_original?: string }): string | undefined {
  if (p?.image_72 || p?.image_48) return p.image_72 ?? p.image_48;
  const o = p?.image_original;
  return o?.includes("avatars.slack-edge.com") ? o.replace(/_original\.(\w+)$/, "_72.$1") : o;
}

const tagKey = (t: HuddleTag | undefined) => (t === undefined ? "" : t === "busy" ? "busy" : t.channel);

function areaCenter(rect: Rect | undefined): Point {
  if (!rect) return { x: MAP_SIZE / 2, y: MAP_SIZE / 2 };
  return { x: rect.x + Math.floor(PERSONAL_AREA_SIZE / 2), y: rect.y + Math.floor(PERSONAL_AREA_SIZE / 2) };
}
