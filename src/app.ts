/**
 * Orchestrates the map: shared state in the state channel, presence, avatar motion, own
 * position sync and the huddle rules. UI components read from it and call its actions.
 */
import { ChimeHuddle } from "./huddle/chime";
import { evaluate, type Action, type ZoneKey } from "./huddle/rules";
import { HuddleTracker } from "./huddle/tracker";
import { clampToMap, rectsOverlap, type Point, type Rect } from "./map/geometry";
import { Motion } from "./map/motion";
import { randomFreeArea } from "./map/placement";
import type { SlackEvent } from "./slack/bridge";
import { SlackApiError, type SlackApi, type SlackMessage } from "./slack/api";
import { serialize, type StateMessage } from "./state/protocol";
import { Store, tsSeconds, validAreaRect, type Area, type RawMessage } from "./state/store";
import {
  CLAIM_TTL_S,
  KEY_SYNC_INTERVAL_MS,
  PERSONAL_AREA_SIZE,
  POOL_PREFIX,
  POOL_SIZE,
  STATE_CHANNEL,
  ZONE_DEBOUNCE_MS,
  poolChannelName,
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
  readonly motions = new Map<string, Motion>();
  readonly channelNames = new Map<string, string>();
  readonly locked = new Set<string>();

  stateChannel = "";
  pool: string[] = [];
  zone: ZoneKey = "none";
  status = "Loading…";
  ready = false;

  private myMapTs?: string;
  private prevGroup = new Set<string>();
  private pendingSync: StateMessage | null = null;
  private syncing = false;
  private lastSyncAt = 0;
  private keyboardWalking = false;
  private lastStepAt = 0;
  private pendingAction: { key: string; since: number } | null = null;
  /** Zone the user left a huddle in by hand; no auto-join until they change zone. */
  private suppressedZone: ZoneKey | null = null;
  private acting = false;
  private actionCooldownUntil = 0;
  private listeners = new Set<() => void>();
  private postPresence: (ids: string[]) => void = () => {};

  constructor(
    readonly api: SlackApi,
    readonly me: string,
  ) {
    this.chime = new ChimeHuddle(api);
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

  async start(postPresence: (ids: string[]) => void) {
    this.postPresence = postPresence;
    this.setStatus("Setting up channels…");
    await this.bootstrapChannels();

    this.setStatus("Loading map…");
    const history = await this.api.history(this.stateChannel);
    this.store.load(history.map(toRaw).filter((m): m is RawMessage => m !== null));
    for (const p of this.store.positions.values()) this.motions.set(p.user, new Motion(p.target ?? p.pos));

    await this.ensureOwnState();
    this.store.onChange(() => this.onStoreChange());
    this.onStoreChange();
    await this.refreshHuddles();

    setInterval(() => this.tick(performance.now()), 50);
    setInterval(() => void this.refreshHuddles().catch(() => {}), 60_000);
    setInterval(() => void this.sweepClaims().catch(() => {}), 10_000);

    this.ready = true;
    this.setStatus("");
  }

  private async bootstrapChannels() {
    const state = (await this.api.findChannel(STATE_CHANNEL)) ?? (await this.api.createChannel(STATE_CHANNEL));
    if (!state.is_member) await this.api.joinChannel(state.id).catch(() => {});
    this.stateChannel = state.id;

    const found = new Map((await this.api.searchChannels(POOL_PREFIX)).map((c) => [c.name, c]));
    const pool: string[] = [];
    for (let i = 0; i < POOL_SIZE; i++) {
      const name = poolChannelName(i);
      let ch = found.get(name);
      if (!ch) {
        try {
          ch = await this.api.createChannel(name);
        } catch (e) {
          // Someone else created it meanwhile.
          if (e instanceof SlackApiError && e.code === "name_taken") ch = await this.api.findChannel(name);
          else throw e;
        }
      }
      if (!ch) continue;
      if (!ch.is_member) await this.api.joinChannel(ch.id).catch(() => {});
      pool.push(ch.id);
    }
    this.pool = pool;
  }

  /** Own personal area and MAP message, created on first use. */
  private async ensureOwnState() {
    const areaTs = this.store.personalAreaTs(this.me);
    let area = this.store.areas.find((a) => a.key === this.me);
    if (!area) {
      const rect = randomFreeArea(this.store.areas.map((a) => a.rect));
      if (!rect) throw new Error("The map is full");
      const text = serialize({ kind: "area", key: this.me, rect });
      if (areaTs) await this.api.updateMessage(this.stateChannel, areaTs, text);
      else await this.postState(text);
      if (areaTs) this.store.upsert({ ts: areaTs, user: this.me, text });
      area = this.store.areas.find((a) => a.key === this.me);
    }

    const maps = this.store.ownMessages(this.me, "map");
    this.myMapTs = maps[0]?.raw.ts;
    for (const extra of maps.slice(1)) await this.api.deleteMessage(this.stateChannel, extra.raw.ts).catch(() => {});

    const known = this.store.positions.get(this.me);
    const start = known ? (known.target ?? known.pos) : areaCenter(area?.rect);
    this.motions.set(this.me, new Motion(start));
    if (!known) await this.syncNow({ kind: "map", pos: start });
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
      default:
        this.tracker.handle(e);
    }
  }

  private onStoreChange() {
    const now = performance.now();
    for (const p of this.store.positions.values()) {
      if (p.user === this.me) continue;
      const motion = this.motions.get(p.user);
      if (!motion) this.motions.set(p.user, new Motion(p.target ?? p.pos));
      else motion.walkTo(p.target ?? p.pos, now);
    }
    const ids = [...this.store.positions.keys()];
    this.postPresence(ids);
    void this.loadUsers(ids);
    void this.loadChannelAreas();
  }

  private loadingUsers = new Set<string>();
  private async loadUsers(ids: string[]) {
    const missing = ids.filter((id) => !this.users.has(id) && !this.loadingUsers.has(id));
    if (missing.length === 0) return;
    for (const id of missing) this.loadingUsers.add(id);
    try {
      for (const u of await this.api.usersInfo(missing)) {
        const info: UserInfo = {
          id: u.id,
          name: u.profile?.display_name || u.real_name || u.name,
          color: `#${u.color ?? "888888"}`,
        };
        const src = u.profile?.image_72 ?? u.profile?.image_48;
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
      this.emit();
    } finally {
      for (const id of missing) this.loadingUsers.delete(id);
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
    const channels = [...this.pool, ...this.store.areas.filter((a) => a.kind === "channel").map((a) => a.key)];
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
    goal = clampToMap(goal);
    this.keyboardWalking = false;
    m.walkTo(goal, performance.now(), Infinity);
    this.queueSync({ kind: "map", pos: m.tile, target: m.destination });
  }

  step(dx: number, dy: number) {
    const m = this.myMotion;
    if (!m) return;
    const now = performance.now();
    if (m.moving && this.keyboardWalking) return; // one step at a time
    m.stop(); // keys override a click walk
    m.step(clampToMap({ x: m.tile.x + dx, y: m.tile.y + dy }), now);
    this.keyboardWalking = true;
    this.lastStepAt = now;
  }

  private queueSync(msg: StateMessage) {
    this.pendingSync = msg;
    void this.flushSync();
  }

  private async syncNow(msg: StateMessage) {
    this.pendingSync = msg;
    await this.flushSync();
  }

  private async flushSync() {
    if (this.syncing || !this.pendingSync) return;
    this.syncing = true;
    const msg = this.pendingSync;
    this.pendingSync = null;
    const text = serialize(msg);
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
        this.queueSync({ kind: "map", pos: me.tile });
      } else if (now - this.lastSyncAt > KEY_SYNC_INTERVAL_MS && !this.syncing) {
        this.lastSyncAt = now;
        this.queueSync({ kind: "map", pos: me.tile });
      }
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
      positions: this.onlinePositions(),
      areas: this.store.areas,
      huddles: this.tracker.active(),
      claims: this.store.claims,
      pool: this.pool,
      current,
      prevGroup: this.prevGroup,
      locked: this.locked,
      nowS: Date.now() / 1000,
    });
    this.prevGroup = res.group;
    if (res.zone !== this.zone) {
      this.zone = res.zone;
      this.suppressedZone = null;
      this.emit();
    }
    if (res.zone === this.suppressedZone && (res.action.type === "join" || res.action.type === "start")) return;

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
      if (action.type === "join") await this.chime.join(action.channel);
      else if (action.type === "start") {
        if (action.claimZone) await this.postState(serialize({ kind: "huddle", channel: action.channel, zone: action.claimZone }));
        await this.chime.join(action.channel);
      } else if (action.type === "leave") await this.chime.leave();
    } catch (e) {
      this.actionCooldownUntil = performance.now() + 5000;
      this.setStatus(`Huddle ${action.type} failed: ${(e as Error).message}`);
    } finally {
      this.acting = false;
    }
  }

  /** Leave button: leave and stay out until walking into another zone. */
  async leaveHuddle() {
    this.suppressedZone = this.zone;
    await this.chime.leave();
  }

  /** Delete own claims for pool huddles that are over. */
  private async sweepClaims() {
    const active = this.tracker.active();
    for (const p of this.store.ownMessages(this.me, "huddle")) {
      if (p.msg.kind !== "huddle") continue;
      const channel = p.msg.channel;
      if (active.has(channel) || this.chime.channel === channel) continue;
      if (Date.now() / 1000 - tsSeconds(p.raw.ts) < CLAIM_TTL_S / 2) continue;
      await this.api.deleteMessage(this.stateChannel, p.raw.ts).catch(() => {});
      this.store.remove(p.raw.ts);
    }
  }

  // ---------------------------------------------------------------- editing

  async moveOwnArea(rect: Rect) {
    if (!this.canPlace(this.me, "user", rect)) throw new Error("That spot is taken");
    const text = serialize({ kind: "area", key: this.me, rect });
    const ts = this.store.personalAreaTs(this.me);
    if (ts) {
      await this.api.updateMessage(this.stateChannel, ts, text);
      this.store.upsert({ ts, user: this.me, text });
    } else await this.postState(text);
  }

  /** Create, move or (rect = null) delete a channel area. */
  async saveChannelArea(channel: string, rect: Rect | null, name?: string) {
    if (rect && !this.canPlace(channel, "channel", rect)) throw new Error("Areas can't overlap");
    if (name) this.channelNames.set(channel, name);
    await this.postState(serialize({ kind: "area", key: channel, rect }));
    for (const ts of this.store.supersededAreaTs(this.me, channel)) {
      await this.api.deleteMessage(this.stateChannel, ts).catch(() => {});
      this.store.remove(ts);
    }
    if (rect) void this.refreshHuddles();
  }

}

function areaCenter(rect: Rect | undefined): Point {
  if (!rect) return { x: 500, y: 500 };
  return { x: rect.x + Math.floor(PERSONAL_AREA_SIZE / 2), y: rect.y + Math.floor(PERSONAL_AREA_SIZE / 2) };
}
