import type { App } from "../app";
import type { HuddleCallState, VideoTile } from "../huddle/chime";

/**
 * The meeting dock, after soworker's (itself a port of omoffice's MeetingDock):
 *
 * - A floating card on the map (or the window while the map is closed). Drag it by the header;
 *   it snaps to one of eight spots around the edge. The header toggle makes it fill the map.
 * - One tile per person (camera or avatar, speaking ring, name, muted badge) and one per screen
 *   share. Gallery layout: up to three tiles in a row or a column, whichever fits the videos'
 *   shape best; more make a square-ish grid. Pinning a tile shows it large with the others in a
 *   scrollable column beside it; a pinned tile can go fullscreen, covering the whole map.
 *   A new screen share is pinned once by default.
 * - A status line, and the controls: camera, mic, deafen, share screen, and leave.
 *
 * Tiles are kept per key and moved, never rebuilt, so a <video> bound to a Chime tile keeps playing.
 */

type Slot = "tl" | "tc" | "tr" | "ml" | "mr" | "bl" | "bc" | "br";
const SLOT_KEY = "vs-meeting-slot";
const MARGIN = 16;
const GAP = 8;

interface TileSpec {
  key: string;
  user: string;
  video?: VideoTile;
  content: boolean;
  self: boolean;
}

interface Tile {
  el: HTMLElement;
  face: HTMLElement;
  name: HTMLElement;
  muted: HTMLElement;
  buttons: HTMLElement;
  video?: HTMLVideoElement;
  tileId?: number;
}

export class HuddleBar {
  readonly el = document.createElement("div");
  private header = document.createElement("div");
  private title = document.createElement("div");
  private fullBtn = document.createElement("button");
  private stage = document.createElement("div");
  private mainCell = document.createElement("div");
  private side = document.createElement("div");
  private status = document.createElement("div");
  private controls = document.createElement("div");
  private tiles = new Map<string, Tile>();

  private host: HTMLElement = document.body;
  private slot: Slot = (localStorage.getItem(SLOT_KEY) as Slot | null) ?? "br";
  private full = false;
  private pinned: string | null = null;
  private tileFull = false;
  /** The screen share pinned automatically, so it pins once and a manual unpin sticks. */
  private lastAuto: string | null = null;
  private drag: { grabX: number; grabY: number } | null = null;
  private idleTimer = 0;
  private error = "";
  private specs: TileSpec[] = [];

  constructor(
    private readonly app: App,
    /** The map view; the dock lives on it while it is open. */
    private readonly mapRoot: HTMLElement,
    /** The people list over Slack's sidebar; a full dock covers it too. */
    private readonly peopleRoot: HTMLElement,
  ) {
    this.el.className = "vs-meeting";
    this.header.className = "vs-meeting-header";
    this.title.className = "vs-meeting-title";
    this.fullBtn.className = "vs-icon-btn vs-small";
    this.fullBtn.dataset.action = "full";
    this.header.append(this.title, this.fullBtn);
    this.stage.className = "vs-stage";
    this.mainCell.className = "vs-stage-main";
    this.side.className = "vs-stage-side";
    this.stage.append(this.mainCell, this.side);
    this.status.className = "vs-meeting-status";
    this.controls.className = "vs-meeting-controls";
    this.el.append(this.header, this.stage, this.status, this.controls);
    document.body.append(this.el);

    app.onChange(() => this.render());
    this.el.addEventListener("click", (e) => this.onClick(e));
    this.header.addEventListener("pointerdown", (e) => this.startDrag(e));
    window.addEventListener("resize", () => this.place());
    // The map and people panels follow Slack's panels (sidebar resize, threads opening).
    const follow = new ResizeObserver(() => this.place());
    follow.observe(mapRoot);
    follow.observe(peopleRoot);
    new ResizeObserver(() => this.layoutTiles()).observe(this.stage);
    // A fullscreen tile shows its buttons briefly after the pointer moves.
    this.el.addEventListener("pointermove", () => {
      if (!this.tileFull) return;
      this.el.classList.add("vs-pointer");
      clearTimeout(this.idleTimer);
      this.idleTimer = window.setTimeout(() => this.el.classList.remove("vs-pointer"), 500);
    });
    window.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || !this.app.chime.state || (!this.tileFull && !this.full)) return;
      e.stopPropagation();
      if (this.tileFull) this.tileFull = false;
      else this.full = false;
      this.render();
    });
  }

  /** The map opened or closed: move onto it, or back to the window. */
  setMapOpen(open: boolean) {
    this.host = open ? this.mapRoot : document.body;
    this.place();
  }

  // ---------------------------------------------------------------- input

  private onClick(e: MouseEvent) {
    const target = (e.target as HTMLElement).closest<HTMLElement>("[data-action]");
    const chime = this.app.chime;
    const run = (p: Promise<unknown>) =>
      p.then(
        () => (this.error = ""),
        (err: Error) => {
          // Cancelling the screen picker is not an error worth showing.
          this.error = err.name === "NotAllowedError" ? "" : err.message;
          this.render();
        },
      );
    switch (target?.dataset.action) {
      case "mic":
        return chime.toggleMute();
      case "camera":
        return void run(chime.toggleCamera());
      case "deafen":
        return chime.toggleDeafen();
      case "share":
        return void run(chime.toggleShare());
      case "leave":
        return void this.app.hangUp();
      case "full":
        this.full = !this.full;
        return this.render();
      case "pin": {
        const key = target.closest<HTMLElement>("[data-tile]")?.dataset.tile ?? null;
        this.tileFull = false;
        this.pinned = this.pinned === key ? null : key;
        return this.render();
      }
      case "tile-full":
        this.tileFull = !this.tileFull;
        return this.render();
    }
  }

  private startDrag(e: PointerEvent) {
    if (this.full || e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
    const r = this.el.getBoundingClientRect();
    this.drag = { grabX: e.clientX - r.left, grabY: e.clientY - r.top };
    this.el.classList.add("vs-dragging");
    const hostRect = () => (this.host === document.body ? new DOMRect(0, 0, innerWidth, innerHeight) : this.host.getBoundingClientRect());
    const move = (ev: PointerEvent) => {
      if (!this.drag) return;
      const h = hostRect();
      this.el.style.left = `${ev.clientX - h.left - this.drag.grabX}px`;
      this.el.style.top = `${ev.clientY - h.top - this.drag.grabY}px`;
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      this.el.classList.remove("vs-dragging");
      this.drag = null;
      // Snap to the spot nearest the card's centre.
      const h = hostRect();
      const d = this.el.getBoundingClientRect();
      this.slot = nearestSlot(d.left - h.left + d.width / 2, d.top - h.top + d.height / 2, h.width, h.height);
      localStorage.setItem(SLOT_KEY, this.slot);
      this.place();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    e.preventDefault();
  }

  // ---------------------------------------------------------------- render

  private zoneLabel(): string {
    const z = this.app.zone;
    const area = this.app.store.areas.find((a) => z === `area:${a.key}` || z === `channel:${a.key}`);
    if (!area) return "Meeting";
    return area.kind === "user" ? `${this.app.areaName(area)}'s desk` : this.app.areaName(area);
  }

  render() {
    const s = this.app.chime.state;
    this.el.classList.toggle("vs-open", s !== null);
    document.documentElement.classList.toggle("vs-in-meeting", s !== null);
    if (!s) {
      Object.assign(this, { full: false, tileFull: false, pinned: null, lastAuto: null, error: "", specs: [] });
      for (const t of this.tiles.values()) t.el.remove();
      this.tiles.clear();
      return;
    }
    this.specs = this.tileSpecs(s);
    // A new screen share is pinned once; a pinned tile that went away unpins.
    const share = this.specs.find((t) => t.content);
    if (share && share.key !== this.lastAuto && !this.specs.some((t) => t.key === this.lastAuto)) {
      this.pinned = share.key;
      this.lastAuto = share.key;
    }
    if (!this.specs.some((t) => t.content && t.key === this.lastAuto)) this.lastAuto = null;
    if (this.pinned && !this.specs.some((t) => t.key === this.pinned)) {
      this.pinned = null;
      this.tileFull = false;
    }
    if (!this.pinned) this.tileFull = false;

    this.el.classList.toggle("vs-full", this.full);
    this.el.classList.toggle("vs-tile-full", this.tileFull);
    this.el.classList.toggle("vs-pinned", this.pinned !== null);
    this.title.textContent = this.zoneLabel();
    this.fullBtn.title = this.full ? "Shrink" : "Fill the map";
    this.fullBtn.innerHTML = this.full ? ICONS.minimize : ICONS.maximize;

    const others = [...s.attendees].filter((u) => u !== this.app.me).length;
    this.status.classList.toggle("vs-error", !!this.error);
    this.status.textContent =
      this.error ||
      (s.connection === "connecting"
        ? "Connecting…"
        : s.connection === "poor"
          ? "Poor connection"
          : others === 0
            ? "Waiting for others"
            : "Connected") + (s.deafened ? " · Not hearing the meeting" : "");

    this.renderControls(s);
    this.renderTiles(s);
    this.place();
  }

  private tileSpecs(s: HuddleCallState): TileSpec[] {
    const cameraOf = new Map([...s.tiles.values()].filter((t) => !t.content).map((t) => [t.user, t]));
    const others = [...s.attendees].filter((u) => u !== this.app.me).sort((a, b) => this.nameOf(a).localeCompare(this.nameOf(b)));
    const people = [this.app.me, ...others].map((u) => ({
      key: u === this.app.me ? "self" : `user:${u}`,
      user: u,
      video: cameraOf.get(u),
      content: false,
      self: u === this.app.me,
    }));
    const shares = [...s.tiles.values()]
      .filter((t) => t.content)
      .map((t) => ({ key: `share:${t.user}`, user: t.user, video: t, content: true, self: t.user === this.app.me }));
    return [...people, ...shares];
  }

  private renderControls(s: HuddleCallState) {
    const btn = (action: string, icon: string, title: string, cls = "", label = "") =>
      `<button data-action="${action}" class="vs-icon-btn ${cls}" title="${title}">${icon}${label ? `<span>${label}</span>` : ""}</button>`;
    // The share label goes when the row would not fit.
    const shareLabel = s.sharing ? "Stop sharing screen" : "Share screen";
    const roomy = this.el.clientWidth >= 440 || this.full;
    this.controls.innerHTML = [
      btn("camera", s.camera ? ICONS.video : ICONS.videoOff, s.camera ? "Turn camera off" : "Turn camera on", s.camera ? "vs-active" : ""),
      btn("mic", s.muted ? ICONS.micOff : ICONS.mic, s.muted ? "Unmute" : "Mute", s.muted ? "" : "vs-on"),
      btn("deafen", s.deafened ? ICONS.headphonesOff : ICONS.headphones, s.deafened ? "Hear the meeting" : "Stop hearing the meeting", s.deafened ? "vs-warn" : "vs-on"),
      btn("share", s.sharing ? ICONS.stop : ICONS.monitor, shareLabel, s.sharing ? "vs-active" : "", roomy ? shareLabel : ""),
      `<span class="vs-spacer"></span>`,
      btn("leave", ICONS.phoneOff, "Leave and go to your desk", "vs-leave vs-round"),
    ].join("");
  }

  private renderTiles(s: HuddleCallState) {
    const keep = new Set(this.specs.map((t) => t.key));
    for (const [key, t] of this.tiles) {
      if (keep.has(key)) continue;
      t.el.remove();
      this.tiles.delete(key);
    }
    let sideIndex = 0;
    for (const spec of this.specs) {
      const t = this.tiles.get(spec.key) ?? this.createTile(spec.key);
      this.updateTile(t, spec, s);
      // Pinned: that tile in the main cell, the rest in the side column. Gallery: all in the main cell.
      const parent = this.pinned === null || this.pinned === spec.key ? this.mainCell : this.side;
      if (parent === this.side) {
        if (this.side.children[sideIndex] !== t.el) this.side.insertBefore(t.el, this.side.children[sideIndex] ?? null);
        sideIndex++;
      } else if (t.el.parentElement !== this.mainCell || this.pinned === null) {
        this.mainCell.append(t.el);
      }
    }
    this.layoutTiles();
  }

  private createTile(key: string): Tile {
    const el = document.createElement("div");
    el.className = "vs-tile";
    el.dataset.tile = key;
    const face = document.createElement("div");
    face.className = "vs-tile-face";
    const name = document.createElement("div");
    name.className = "vs-tile-name";
    const muted = document.createElement("div");
    muted.className = "vs-tile-muted";
    muted.innerHTML = ICONS.micOff;
    const buttons = document.createElement("div");
    buttons.className = "vs-tile-btns";
    el.append(face, name, muted, buttons);
    const t: Tile = { el, face, name, muted, buttons };
    this.tiles.set(key, t);
    return t;
  }

  private updateTile(t: Tile, spec: TileSpec, s: HuddleCallState) {
    const info = this.app.users.get(spec.user);
    t.el.classList.toggle("vs-share", spec.content);
    t.el.classList.toggle("vs-speaking", !spec.content && s.speaking.has(spec.user));

    // Media: the video, or the avatar (picture or first letter).
    if (spec.video) {
      if (!t.video) {
        t.video = document.createElement("video");
        t.video.autoplay = t.video.playsInline = t.video.muted = true;
      }
      if (t.tileId !== spec.video.id) {
        t.tileId = spec.video.id;
        this.app.chime.bindVideo(spec.video.id, t.video);
      }
      t.video.classList.toggle("vs-mirror", spec.self && !spec.content);
      if (t.el.firstChild !== t.video) t.face.replaceWith(t.video);
    } else {
      if (t.video?.isConnected) t.video.replaceWith(t.face);
      t.video = undefined;
      t.tileId = undefined;
      const bg = info?.image ? `url("${info.image.src}")` : "";
      if (t.face.style.backgroundImage !== bg) t.face.style.backgroundImage = bg;
      t.face.textContent = info?.image ? "" : this.nameOf(spec.user).slice(0, 1).toUpperCase();
    }

    const name = spec.self ? "You" : this.nameOf(spec.user);
    t.name.textContent = spec.content ? (spec.self ? "Your screen" : `${name}'s screen`) : name;
    const muted = !spec.content && (spec.self ? s.muted : s.mutedUsers.has(spec.user));
    t.muted.style.display = muted ? "" : "none";

    // Hover buttons: fullscreen on the pinned tile, and pin / unpin. A fullscreen tile has only
    // the fullscreen toggle.
    const pinned = this.pinned === spec.key;
    const btns = this.tileFull
      ? [["tile-full", ICONS.minimize, "Exit fullscreen"]]
      : [
          ...(pinned ? [["tile-full", ICONS.fullscreen, "Fullscreen"]] : []),
          ["pin", pinned ? ICONS.minimize : ICONS.maximize, pinned ? "Unpin" : "Pin"],
        ];
    const html = btns.map(([a, i, title]) => `<button data-action="${a}" title="${title}" class="${a === "pin" && pinned ? "vs-on" : ""}">${i}</button>`).join("");
    if (t.buttons.innerHTML !== html) t.buttons.innerHTML = html;
    t.el.classList.toggle("vs-pinned-tile", pinned);
  }

  /** Gallery columns and rows for the tiles in the main cell. */
  private layoutTiles() {
    if (this.pinned !== null) {
      this.mainCell.style.gridTemplateColumns = this.mainCell.style.gridTemplateRows = "";
      return;
    }
    const n = Math.max(1, this.specs.length);
    const aspects = this.specs.flatMap((t) => (t.video && t.video.height > 0 ? [t.video.width / t.video.height] : []));
    const [cols, rows] = grid(n, aspects, this.mainCell.clientWidth, this.mainCell.clientHeight);
    this.mainCell.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
    this.mainCell.style.gridTemplateRows = `repeat(${rows}, minmax(0, 1fr))`;
  }

  /** Size and place the card: a slot on its host, or the whole host. */
  private place() {
    if (!this.app.chime.state) return;
    const onMap = this.host === this.mapRoot;
    const big = this.full || this.tileFull;
    // A full dock on the map covers both Slack panels (people list and map) from the window, so
    // the map's own clipping doesn't cut it off.
    const parent = onMap && !big ? this.mapRoot : document.body;
    if (this.el.parentElement !== parent) parent.append(this.el); // one move: bound videos keep playing
    this.el.classList.toggle("vs-on-map", parent === this.mapRoot);
    this.el.style.borderRadius = "";

    if (big && onMap) {
      const map = this.mapRoot.getBoundingClientRect();
      const people = this.peopleRoot.getBoundingClientRect();
      const left = people.width > 0 ? Math.min(people.left, map.left) : map.left;
      const top = people.width > 0 ? Math.min(people.top, map.top) : map.top;
      const bottom = people.width > 0 ? Math.max(people.bottom, map.bottom) : map.bottom;
      Object.assign(this.el.style, {
        left: `${left}px`,
        top: `${top}px`,
        width: `${map.right - left}px`,
        height: `${bottom - top}px`,
        borderRadius: getComputedStyle(this.mapRoot).borderRadius,
      });
    } else if (big) {
      Object.assign(this.el.style, { left: "0px", top: "0px", width: `${innerWidth}px`, height: `${innerHeight}px` });
    } else if (!this.drag) {
      const hw = onMap ? this.mapRoot.clientWidth : innerWidth;
      const hh = onMap ? this.mapRoot.clientHeight : innerHeight;
      const w = Math.min(500, 0.7 * hw);
      const h = Math.min(300, 0.7 * hh);
      const [x, y] = slotPos(this.slot, w, h, hw, hh);
      Object.assign(this.el.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
    }
    this.layoutTiles();
  }

  private nameOf(user: string) {
    return this.app.users.get(user)?.name ?? user;
  }
}

function slotPos(slot: Slot, w: number, h: number, hw: number, hh: number): [number, number] {
  const x = { l: MARGIN, c: (hw - w) / 2, r: hw - w - MARGIN }[slot[1] as "l" | "c" | "r"];
  const y = { t: MARGIN, m: (hh - h) / 2, b: hh - h - MARGIN }[slot[0] as "t" | "m" | "b"];
  return [x, y];
}

/** The slot nearest a dropped card's centre: a 3x3 grid without its centre square. */
export function nearestSlot(cx: number, cy: number, w: number, h: number): Slot {
  const col = cx < w / 3 ? "l" : cx < (2 * w) / 3 ? "c" : "r";
  const row = cy < h / 3 ? "t" : cy < (2 * h) / 3 ? "m" : "b";
  if (row === "m" && col === "c") return cx < w / 2 ? "ml" : "mr";
  return `${row}${col}` as Slot;
}

/**
 * Columns and rows of the gallery for `n` tiles in a `w`x`h` area. Up to three tiles sit in one
 * row or one column, whichever gives cells closest to the videos' shapes (`aspects`, width /
 * height; 16:9 when nobody has video); more tiles make a square-ish grid.
 */
export function grid(n: number, aspects: number[], w: number, h: number): [number, number] {
  if (n > 3) {
    const cols = Math.ceil(Math.sqrt(n));
    return [cols, Math.ceil(n / cols)];
  }
  const shapes = aspects.length > 0 ? aspects : [16 / 9];
  const gaps = GAP * (n - 1);
  // Distance from the videos' shapes: sum of |log(cell / video)|, so 2x too wide = 2x too tall.
  const off = (cw: number, ch: number) => shapes.reduce((sum, a) => sum + Math.abs(Math.log(cw / Math.max(ch, 1) / a)), 0);
  const row = off((w - gaps) / n, h);
  const column = off(w, (h - gaps) / n);
  return column < row ? [1, n] : [n, 1];
}

/** Line icons (Lucide, ISC license), drawn in the current text color. */
const icon = (body: string) =>
  `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const SLASH = `<line x1="2" x2="22" y1="2" y2="22"/>`;
const HEADPHONES = `<path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3"/>`;
const VIDEO = `<path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5"/><rect x="2" y="6" width="14" height="12" rx="2"/>`;
const ICONS = {
  mic: icon(`<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/>`),
  micOff: icon(
    `${SLASH}<path d="M18.89 13.23A7.12 7.12 0 0 0 19 12v-2"/><path d="M5 10v2a7 7 0 0 0 12 5"/><path d="M15 9.34V5a3 3 0 0 0-5.68-1.33"/><path d="M9 9v3a3 3 0 0 0 5.12 2.12"/><line x1="12" x2="12" y1="19" y2="22"/>`,
  ),
  headphones: icon(HEADPHONES),
  headphonesOff: icon(HEADPHONES + SLASH),
  video: icon(VIDEO),
  videoOff: icon(VIDEO + SLASH),
  monitor: icon(`<rect width="20" height="14" x="2" y="3" rx="2"/><line x1="8" x2="16" y1="21" y2="21"/><line x1="12" x2="12" y1="17" y2="21"/>`),
  stop: icon(`<circle cx="12" cy="12" r="10"/><rect x="9" y="9" width="6" height="6" rx="1"/>`),
  phoneOff: icon(
    `<path d="M10.68 13.31a16 16 0 0 0 3.41 2.6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7 2 2 0 0 1 1.72 2v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.42 19.42 0 0 1-3.33-2.67m-2.67-3.34a19.79 19.79 0 0 1-3.07-8.63A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91"/>${SLASH}`,
  ),
  maximize: icon(`<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" x2="14" y1="3" y2="10"/><line x1="3" x2="10" y1="21" y2="14"/>`),
  minimize: icon(`<polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" x2="21" y1="10" y2="3"/><line x1="3" x2="10" y1="21" y2="14"/>`),
  fullscreen: icon(`<path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/>`),
};

export const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
