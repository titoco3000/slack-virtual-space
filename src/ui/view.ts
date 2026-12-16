/**
 * The Map view: canvas renderer, camera, movement input and edit mode.
 */
import type { App } from "../app";
import { clampToMap, inMap, type Point, type Rect } from "../map/geometry";
import { CHANNEL_AREA_MIN, MAP_SIZE } from "../shared/constants";
import type { Area } from "../state/store";
import { objects, walls, type Cell } from "../map/layout";
import { EditPanel } from "./editor";
import { flatCamera, SIN, T, TiltedCamera, type Camera } from "./camera";
import { PixelRenderer, WALL_HEIGHT } from "./pixels";
import { LookPanel, Palette, type LookTab } from "./tile-panels";
import { loadDefault, openTileset } from "./tileset";

const TILE = 24;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 2;
/** How each user sees the map. */
const MODES = { basic: "Basic", pixelated: "Pixelated", "3d": "3D pixelated" } as const;
type Mode = keyof typeof MODES;
const MODE_KEY = "vs-view-mode";

const KEYS: Record<string, [number, number]> = {
  ArrowUp: [0, -1], KeyW: [0, -1],
  ArrowDown: [0, 1], KeyS: [0, 1],
  ArrowLeft: [-1, 0], KeyA: [-1, 0],
  ArrowRight: [1, 0], KeyD: [1, 0],
};

type Drag =
  | { kind: "paint"; last: Point }
  | { kind: "pan"; start: Point; offset: Point; moved: boolean }
  | { kind: "move-area"; area: Area; grab: Point; rect: Rect }
  | { kind: "resize-area"; area: Area; rect: Rect }
  | { kind: "draw-area"; channel: string; name: string; start: Point; rect: Rect };

export class MapView {
  private canvas = document.createElement("canvas");
  private ctx = this.canvas.getContext("2d")!;
  private minimap = document.createElement("canvas");
  private status = document.createElement("div");
  private editButton = document.createElement("button");
  private panel: EditPanel;
  private menu = document.createElement("div");
  private palette = new Palette(() => this.renderPanels());
  private look: LookPanel;
  private pixels = new PixelRenderer();
  /** File of the tileset shown or being loaded, null for the default, undefined for none yet. */
  private shownTileset: string | null | undefined;
  private flashing: ReturnType<typeof setTimeout> | undefined;
  private mode: Mode = "basic";
  private modeButtons = new Map<Mode, HTMLButtonElement>();
  /** Edit tools, shown in the sidebar in place of the people list. */
  private tools = document.createElement("div");

  private open = false;
  private zoom = 1;
  /** Camera offset from own avatar, in tiles (drag to pan). */
  private offset: Point = { x: 0, y: 0 };
  private held = new Set<string>();
  private drag: Drag | null = null;
  private hover: Point | null = null;
  editing = false;
  selected: string | null = null;
  /** Channel picked in the edit panel, waiting to be drawn. */
  placing: { channel: string; name: string } | null = null;

  /** `root` is the view container the sidebar already shows and hides. */
  constructor(
    private readonly app: App,
    readonly root: HTMLElement,
    private readonly sidebar: HTMLElement,
  ) {
    this.canvas.className = "vs-main";
    this.canvas.tabIndex = 0;
    this.minimap.className = "vs-minimap";
    this.minimap.width = this.minimap.height = 160;
    this.status.className = "vs-status";

    const toolbar = document.createElement("div");
    toolbar.className = "vs-toolbar";
    const btn = (label: string, title: string, fn: () => void) => {
      const b = document.createElement("button");
      b.className = "vs-btn";
      b.textContent = label;
      b.title = title;
      b.addEventListener("click", fn);
      toolbar.append(b);
      return b;
    };
    btn("−", "Zoom out", () => this.setZoom(this.zoom / 1.25));
    btn("+", "Zoom in", () => this.setZoom(this.zoom * 1.25));
    btn("⌖", "Center on me", () => this.recenter());
    this.editButton = btn("Edit", "Edit the map, or change how it looks", () => this.toggleMenu());
    this.menu.className = "vs-menu";
    const item = (label: string, fn: () => void) => {
      const b = document.createElement("button");
      b.textContent = label;
      b.addEventListener("click", () => {
        this.toggleMenu(false);
        fn();
      });
      this.menu.append(b);
    };
    const look = (tab: LookTab) => () => {
      this.setEditing(false);
      if (this.mode === "basic") this.setMode("3d"); // the basic map has neither
      this.look.show(tab);
    };
    item("Edit map", () => this.setEditing(true));
    item("Change tileset", look("tileset"));
    item("Change avatar", look("avatar"));
    const modes = document.createElement("div");
    modes.className = "vs-modes";
    const change = document.createElement("button");
    change.textContent = "Change view mode";
    change.addEventListener("click", () => modes.classList.toggle("vs-open"));
    for (const [mode, label] of Object.entries(MODES) as [Mode, string][]) {
      const b = document.createElement("button");
      b.textContent = label;
      b.addEventListener("click", () => {
        this.toggleMenu(false);
        this.setMode(mode);
      });
      this.modeButtons.set(mode, b);
      modes.append(b);
    }
    this.menu.append(change, modes);
    toolbar.append(this.menu);
    window.addEventListener("pointerdown", (e) => {
      const t = e.target as Node;
      if (!this.menu.contains(t) && !this.editButton.contains(t)) this.toggleMenu(false);
    });

    this.panel = new EditPanel(app, this);
    this.look = new LookPanel(app, () => this.pixels.tileset, () => this.renderPanels());
    this.root.replaceChildren(this.canvas, this.status, toolbar, this.minimap);
    this.tools.className = "vs-tools";
    this.tools.append(this.panel.el, this.palette.el, this.look.el);
    this.sidebar.append(this.tools);
    const saved = localStorage.getItem(MODE_KEY) as Mode | null;
    this.setMode(saved && saved in MODES ? saved : "basic");

    this.bindInput();
    app.onChange(() => {
      if (!this.flashing) this.status.textContent = app.status;
      void this.updateTileset();
    });
    requestAnimationFrame(this.frame);
  }

  private toggleMenu(open = !this.menu.classList.contains("vs-open")) {
    this.menu.classList.toggle("vs-open", open);
    this.editButton.classList.toggle("vs-on", open || this.editing);
  }

  private setMode(mode: Mode) {
    this.mode = mode;
    localStorage.setItem(MODE_KEY, mode);
    for (const [m, b] of this.modeButtons) b.classList.toggle("vs-on", m === mode);
    void this.updateTileset();
    if (mode === "basic") {
      this.palette.brush = null;
      this.look.show(null);
    }
    this.renderPanels();
  }

  /** Loads the workspace's tileset if it isn't the one shown. */
  private async updateTileset() {
    const wanted = this.app.store.tileset;
    if (this.mode === "basic" || !this.app.ready || this.shownTileset === wanted) return;
    this.shownTileset = wanted;
    try {
      const tileset = wanted ? await openTileset(await this.app.api.downloadFile(wanted)) : await loadDefault();
      if (this.shownTileset !== wanted) return; // changed again meanwhile
      this.pixels.tileset = tileset;
    } catch (e) {
      if (this.shownTileset !== wanted) return;
      this.flash(`Couldn't load the workspace's tileset: ${(e as Error).message}`);
      this.pixels.tileset ??= await loadDefault();
      // It may not be there yet right after an upload.
      setTimeout(() => {
        if (this.shownTileset === wanted) this.shownTileset = undefined;
        void this.updateTileset();
      }, 15_000);
    }
    this.renderPanels();
  }

  private renderPanels() {
    this.palette.render(this.pixels.tileset, this.editing && this.mode !== "basic");
    this.look.render();
    this.sidebar.classList.toggle("vs-tools-open", this.editing || !!this.look.tab);
  }

  /** Drop any manual pan and follow my avatar again. */
  recenter() {
    this.offset = { x: 0, y: 0 };
  }

  setOpen(open: boolean) {
    this.open = open;
    this.held.clear();
    if (open) {
      this.root.classList.toggle("vs-dark", isDarkTheme());
      this.canvas.focus();
    } else this.setEditing(false);
  }

  setEditing(on: boolean) {
    this.editing = on;
    this.toggleMenu(false);
    this.canvas.classList.toggle("vs-edit", on);
    if (on) this.look.show(null);
    else {
      this.palette.brush = null;
      this.selected = null;
      this.placing = null;
      this.drag = null;
    }
    this.panel.render();
    this.renderPanels();
  }

  private setZoom(z: number) {
    this.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
  }

  private get scale() {
    if (this.mode === "basic") return TILE * this.zoom;
    // A whole number of screen pixels per picture pixel, so they all look the same size.
    const dpr = window.devicePixelRatio || 1;
    const k = (TILE * this.zoom * dpr) / T;
    return ((k < 1 ? Math.max(0.5, k) : Math.round(k)) * T) / dpr;
  }

  /** Whether the map is drawn with a tileset, and whether in 3D. */
  private get pixelated() {
    return this.mode !== "basic" && !!this.pixels.tileset;
  }
  private get tilted() {
    return this.mode === "3d" && !!this.pixels.tileset;
  }

  private camera(now: number): Camera {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    return this.tilted ? new TiltedCamera(this.center(now), this.scale, w, h) : flatCamera(this.center(now), this.scale, w, h);
  }

  private center(now: number): Point {
    const me = this.app.myMotion?.draw(now) ?? { x: MAP_SIZE / 2, y: MAP_SIZE / 2 };
    return { x: me.x + 0.5 + this.offset.x, y: me.y + 0.5 + this.offset.y };
  }

  private tileAt(clientX: number, clientY: number): Point {
    const r = this.canvas.getBoundingClientRect();
    const p = this.camera(performance.now()).unproject({ x: clientX - r.left, y: clientY - r.top });
    return { x: Math.floor(p.x), y: Math.floor(p.y) };
  }

  /** If a wall of the 3D map is there, the tile in front of it. */
  private wallAt(clientX: number, clientY: number): Point | undefined {
    if (!this.tilted) return;
    const r = this.canvas.getBoundingClientRect();
    const cam = this.camera(performance.now());
    // Follow the line of sight down, from the height of the walls to the ground.
    for (let height = WALL_HEIGHT; height >= 0; height -= 2) {
      const p = cam.unproject({ x: clientX - r.left, y: clientY - r.top }, height);
      const tile = { x: Math.floor(p.x), y: Math.floor(p.y) };
      if (walls.has(this.app.layout.get("ground", tile))) return { x: tile.x, y: tile.y + 1 };
    }
  }

  // ---------------------------------------------------------------- input

  private bindInput() {
    const typing = (e: Event) => {
      const t = e.target as HTMLElement | null;
      return !!t && (t.isContentEditable || t.tagName === "INPUT" || t.tagName === "TEXTAREA");
    };
    window.addEventListener(
      "keydown",
      (e) => {
        if (!this.open || typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.key === "Escape" && this.menu.classList.contains("vs-open")) return this.toggleMenu(false);
        if (e.key === "Escape" && this.editing) return this.setEditing(false);
        if (!(e.code in KEYS)) return;
        // Keep Slack from handling our movement keys.
        e.preventDefault();
        e.stopPropagation();
        this.held.add(e.code);
        this.offset = { x: 0, y: 0 };
      },
      true,
    );
    window.addEventListener(
      "keyup",
      (e) => {
        if (this.held.delete(e.code)) e.stopPropagation();
      },
      true,
    );
    window.addEventListener("blur", () => this.held.clear());

    this.canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        this.setZoom(this.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
      },
      { passive: false },
    );

    this.canvas.addEventListener("mousedown", (e) => this.onMouseDown(e));
    window.addEventListener("mousemove", (e) => this.onMouseMove(e));
    window.addEventListener("mouseup", (e) => this.onMouseUp(e));

    this.minimap.addEventListener("click", (e) => {
      const r = this.minimap.getBoundingClientRect();
      const p = clampToMap({ x: ((e.clientX - r.left) / r.width) * MAP_SIZE, y: ((e.clientY - r.top) / r.height) * MAP_SIZE });
      if (this.editing) {
        const me = this.app.myMotion?.tile ?? p;
        this.offset = { x: p.x - me.x, y: p.y - me.y };
      } else {
        this.offset = { x: 0, y: 0 };
        this.app.walkTo(p);
      }
    });
  }

  private onMouseDown(e: MouseEvent) {
    if (e.button !== 0) return;
    this.canvas.focus();
    const t = this.tileAt(e.clientX, e.clientY);
    if (this.editing) {
      if (this.palette.brush) {
        this.drag = { kind: "paint", last: t };
        this.paint(t);
        return;
      }
      if (this.placing) {
        const rect = { x: t.x, y: t.y, w: 1, h: 1 };
        this.drag = { kind: "draw-area", ...this.placing, start: t, rect };
        return;
      }
      const area = this.app.store.areaAt(t);
      const editable = area && (area.kind === "channel" || area.key === this.app.me || area.temp);
      if (area && editable) {
        this.selected = area.key;
        this.panel.render();
        const r = area.rect;
        const corner = area.kind === "channel" && t.x === r.x + r.w - 1 && t.y === r.y + r.h - 1;
        this.drag = corner
          ? { kind: "resize-area", area, rect: { ...r } }
          : { kind: "move-area", area, grab: { x: t.x - r.x, y: t.y - r.y }, rect: { ...r } };
        return;
      }
      this.selected = null;
      this.panel.render();
    }
    this.drag = { kind: "pan", start: { x: e.clientX, y: e.clientY }, offset: { ...this.offset }, moved: false };
  }

  private onMouseMove(e: MouseEvent) {
    if (!this.open) return;
    const t = this.tileAt(e.clientX, e.clientY);
    this.hover = t;
    const d = this.drag;
    if (!d) return;
    if (d.kind === "paint") {
      if (d.last.x === t.x && d.last.y === t.y) return;
      d.last = t;
      this.paint(t);
    } else if (d.kind === "pan") {
      const dx = e.clientX - d.start.x;
      const dy = e.clientY - d.start.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) d.moved = true;
      if (d.moved) this.offset = { x: d.offset.x - dx / this.scale, y: d.offset.y - dy / this.scale / (this.tilted ? SIN : 1) };
    } else if (d.kind === "move-area") {
      d.rect = { ...d.rect, x: t.x - d.grab.x, y: t.y - d.grab.y };
    } else if (d.kind === "resize-area") {
      d.rect = {
        ...d.rect,
        w: Math.max(CHANNEL_AREA_MIN, t.x - d.rect.x + 1),
        h: Math.max(CHANNEL_AREA_MIN, t.y - d.rect.y + 1),
      };
    } else if (d.kind === "draw-area") {
      const x = Math.min(d.start.x, t.x);
      const y = Math.min(d.start.y, t.y);
      d.rect = { x, y, w: Math.abs(t.x - d.start.x) + 1, h: Math.abs(t.y - d.start.y) + 1 };
    }
  }

  private onMouseUp(e: MouseEvent) {
    const d = this.drag;
    this.drag = null;
    if (!d || !this.open) return;
    const save = (p: Promise<unknown>) => p.catch((err: Error) => this.flash(err.message));
    if (d.kind === "pan") {
      if (!d.moved && !this.editing) {
        this.offset = { x: 0, y: 0 };
        this.app.walkTo(this.wallAt(e.clientX, e.clientY) ?? this.tileAt(e.clientX, e.clientY));
      }
    } else if (d.kind === "move-area" || d.kind === "resize-area") {
      const same = d.rect.x === d.area.rect.x && d.rect.y === d.area.rect.y && d.rect.w === d.area.rect.w && d.rect.h === d.area.rect.h;
      if (same) return;
      void save(this.app.saveArea(d.area.key, d.rect));
    } else if (d.kind === "draw-area") {
      this.placing = null;
      this.selected = d.channel;
      void save(this.app.saveArea(d.channel, d.rect, d.name)).then(() => this.panel.render());
      this.panel.render();
    }
  }

  /** Use the picked tile on the map. */
  private paint(p: Point) {
    const brush = this.palette.brush;
    if (!brush || !inMap(p)) return;
    const { layout } = this.app;
    let cells: Cell[] | null;
    if (brush.kind === "objects") cells = layout.place(brush.id, p);
    else if (brush.kind === "erase") {
      cells = layout.clearObjects([p]);
      if (cells.length === 0 && layout.get("ground", p)) cells = [{ ...p, layer: "ground", value: 0 }];
    } else if (layout.get("ground", p) === brush.id) cells = [];
    else {
      cells = [{ ...p, layer: "ground", value: brush.id }];
      if (walls.has(brush.id)) cells.unshift(...layout.clearObjects([p]));
    }
    if (!cells) return this.flash("It doesn't fit there");
    this.app.editTiles(cells);
  }

  flash(msg: string) {
    this.status.textContent = msg;
    clearTimeout(this.flashing);
    this.flashing = setTimeout(() => {
      this.flashing = undefined;
      this.status.textContent = this.app.status;
    }, 4000);
  }

  // ---------------------------------------------------------------- render

  private frame = (now: number) => {
    requestAnimationFrame(this.frame);
    if (!this.open) return;

    // Held keys: one step at a time; the app ignores steps while one is in progress.
    if (this.held.size > 0 && !this.editing) {
      let dx = 0;
      let dy = 0;
      for (const code of this.held) {
        const [x, y] = KEYS[code]!;
        dx += x;
        dy += y;
      }
      if (dx || dy) this.app.step(Math.sign(dx), Math.sign(dy));
    }

    const dpr = window.devicePixelRatio || 1;
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
    }
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const style = getComputedStyle(this.root);
    const color = (v: string) => style.getPropertyValue(v).trim();

    const s = this.scale;
    const { pixelated, tilted } = this;
    const cam = this.camera(now);

    // Floor and grid.
    ctx.fillStyle = color("--vs-floor");
    ctx.fillRect(0, 0, w, h);
    // Tiles in view. The tilted map shows the most at the top.
    const topLeft = cam.unproject({ x: 0, y: 0 });
    const x0 = Math.max(0, Math.floor(topLeft.x));
    const y0 = Math.max(0, Math.floor(topLeft.y));
    const x1 = Math.min(MAP_SIZE, Math.ceil(cam.unproject({ x: w, y: 0 }).x));
    const y1 = Math.min(MAP_SIZE, Math.ceil(cam.unproject({ x: 0, y: h }).y));
    if (!pixelated) {
      const tl = cam.project({ x: 0, y: 0 });
      const br = cam.project({ x: MAP_SIZE, y: MAP_SIZE });
      ctx.fillStyle = "rgba(0,0,0,.25)";
      if (tl.x > 0) ctx.fillRect(0, 0, tl.x, h);
      if (tl.y > 0) ctx.fillRect(0, 0, w, tl.y);
      if (br.x < w) ctx.fillRect(br.x, 0, w - br.x, h);
      if (br.y < h) ctx.fillRect(0, br.y, w, h - br.y);
    }
    const speaking = this.app.chime.state?.speaking ?? new Set<string>();
    const inMyHuddle = this.app.chime.state?.attendees ?? new Set<string>();
    const online = [...this.app.motions].filter(([user]) => this.app.isOnline(user));
    if (pixelated) {
      const people = online.map(([user, motion]) => ({ motion, avatar: this.app.avatarOf(user), speaking: speaking.has(user) }));
      try {
        if (tilted) this.pixels.draw3D(ctx, this.app.layout, people, cam as TiltedCamera, dpr, now, this.editing);
        else this.pixels.draw2D(ctx, this.app.layout, people, this.center(now), s, w, h, dpr, now);
      } catch (e) {
        this.setMode(tilted ? "pixelated" : "basic");
        this.flash((e as Error).message);
        return;
      }
    } else {
      // Walls and furniture, so it is clear where you can't walk.
      ctx.fillStyle = color("--vs-blocked");
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          if (!this.app.layout.blocked({ x, y })) continue;
          const p = cam.project({ x, y });
          ctx.fillRect(p.x, p.y, s + 0.5, s + 0.5);
        }
      }
    }
    if (this.zoom >= 0.5 && (!pixelated || this.editing)) {
      ctx.strokeStyle = pixelated ? "rgba(0,0,0,.15)" : color("--vs-grid");
      ctx.lineWidth = 1;
      ctx.beginPath();
      const snap = (v: number) => (tilted ? v : Math.round(v) + 0.5);
      const line = (from: Point, to: Point) => {
        const [p, q] = [cam.project(from), cam.project(to)];
        ctx.moveTo(snap(p.x), snap(p.y));
        ctx.lineTo(snap(q.x), snap(q.y));
      };
      for (let x = x0; x <= x1; x++) line({ x, y: y0 }, { x, y: y1 });
      for (let y = y0; y <= y1; y++) line({ x: x0, y }, { x: x1, y });
      ctx.stroke();
    }

    // Areas.
    const dragged = this.drag && "area" in this.drag ? this.drag.area.key : null;
    for (const a of this.app.store.areas) {
      if (a.key === dragged) continue;
      this.drawArea(a, a.rect, cam, now, this.app.huddleCountIn(a));
    }

    // Area being edited.
    const d = this.drag;
    if (d && d.kind !== "pan" && d.kind !== "paint") {
      const key = d.kind === "draw-area" ? d.channel : d.area.key;
      const kind = d.kind === "draw-area" ? "channel" : d.area.kind;
      const ok = this.app.canPlace(key, kind, d.rect);
      ctx.fillStyle = ok ? "rgba(43,172,118,.25)" : "rgba(224,30,90,.25)";
      ctx.strokeStyle = ok ? "#2bac76" : "#e01e5a";
      ctx.lineWidth = 2;
      this.outline(d.rect, cam);
      ctx.fill();
      ctx.stroke();
    } else if (this.editing && this.placing && this.hover) {
      ctx.strokeStyle = color("--vs-accent");
      this.outline({ ...this.hover, w: 1, h: 1 }, cam);
      ctx.stroke();
    }

    // Own path preview.
    const mine = this.app.myMotion;
    if (mine && mine.path.length > 1) {
      ctx.fillStyle = color("--vs-accent");
      for (const step of mine.path) {
        const p = cam.project({ x: step.x + 0.5, y: step.y + 0.5 });
        if (p.x < -s || p.y < -s || p.x > w + s || p.y > h + s) continue;
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(1.5, s * 0.08), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Avatars.
    this.drawBrush(cam);
    for (const [user, motion] of online) {
      const pos = motion.draw(now);
      const c = cam.project({ x: pos.x + 0.5, y: pos.y + 0.5 });
      if (c.x < -s || c.y < -s || c.x > w + s || c.y > h + s) continue;
      const hovered = !!this.hover && this.hover.x === motion.tile.x && this.hover.y === motion.tile.y;
      if (pixelated) this.drawName(user, c, s * 0.5, s, hovered);
      else this.drawAvatar(user, c, s, speaking.has(user), inMyHuddle.has(user), hovered);
    }

    this.drawMinimap(this.center(now), w / s, h / s / (tilted ? SIN : 1));
  };

  /** Where the picked tile would go. */
  private drawBrush(cam: Camera) {
    const brush = this.palette.brush;
    const at = this.hover;
    if (!this.editing || !brush || !at) return;
    const { layout } = this.app;
    const o = brush.kind === "objects" ? objects.get(brush.id) : undefined;
    const covered = o ? { x: at.x, y: at.y - o.h + 1, w: o.w, h: o.h } : { ...at, w: 1, h: 1 };
    const ok = inMap(at) && (!o || layout.place(o.id, at));
    this.ctx.fillStyle = ok ? "rgba(43,172,118,.4)" : "rgba(224,30,90,.4)";
    this.outline(covered, cam);
    this.ctx.fill();
  }

  /** Starts a path around some tiles, to fill or stroke. */
  private outline(r: Rect, cam: Camera) {
    this.ctx.beginPath();
    for (const [x, y] of [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]] as const) {
      const p = cam.project({ x, y });
      this.ctx.lineTo(p.x, p.y);
    }
    this.ctx.closePath();
  }

  private drawArea(a: Area, r: Rect, cam: Camera, now: number, inHuddle: number) {
    const ctx = this.ctx;
    const s = this.scale;
    const p = cam.project(r);
    const ww = cam.project({ x: r.x + r.w, y: r.y }).x - p.x;
    this.outline(r, cam);
    const isMine = a.key === this.app.me;
    const base = a.kind === "user" ? (this.app.users.get(a.key)?.color ?? "#888888") : "#1264a3";
    ctx.fillStyle = hexAlpha(base, a.kind === "user" ? 0.18 : 0.12);
    if (!this.pixelated) ctx.fill();
    ctx.lineWidth = this.selected === a.key ? 3 : isMine ? 2 : 1;
    ctx.strokeStyle = hexAlpha(base, 0.8);
    // Temporary areas (owner hasn't opened the map) are dashed.
    ctx.setLineDash(a.temp ? [6, 4] : []);
    if (inHuddle > 0) {
      const pulse = 0.5 + 0.5 * Math.sin(now / 300);
      ctx.strokeStyle = `rgba(43,172,118,${0.5 + pulse * 0.5})`;
      ctx.lineWidth = 3;
    }
    // Lines on the ground would cross the walls and furniture of the pixelated maps.
    if (!this.pixelated || this.editing || inHuddle > 0) ctx.stroke();
    ctx.setLineDash([]);

    if (this.zoom >= 0.4) {
      const locked = a.kind === "channel" && this.app.locked.has(a.key) ? " 🔒" : "";
      const count = inHuddle > 0 ? `  🎧 ${inHuddle}` : "";
      ctx.font = `700 ${Math.max(10, Math.min(14, s * 0.5))}px Lato, sans-serif`;
      ctx.textBaseline = "top";
      const label = `${this.app.areaName(a)}${locked}${count}`;
      const width = Math.max(ww - 8, 40);
      if (this.pixelated) {
        // On a plate, to stay readable on any wall.
        ctx.fillStyle = "rgba(0,0,0,.6)";
        ctx.fillRect(p.x, p.y, Math.min(ctx.measureText(label).width, width) + 8, Math.max(12, Math.min(14, s * 0.5)) + 6);
      }
      ctx.fillStyle = this.pixelated ? "#fff" : hexAlpha(base, 1);
      ctx.fillText(label, p.x + 4, p.y + 4, width);
    }
    if (this.editing && a.kind === "channel" && this.selected === a.key) {
      ctx.fillStyle = "#1264a3";
      const [x, y] = [r.x + r.w, r.y + r.h];
      this.outline({ x: x - 0.4, y: y - 0.4, w: 0.4, h: 0.4 }, cam);
      ctx.fill();
    }
  }

  private drawAvatar(user: string, c: Point, s: number, speaking: boolean, inHuddle: boolean, hovered: boolean) {
    const ctx = this.ctx;
    const info = this.app.users.get(user);
    const r = s * 0.45;
    ctx.save();
    ctx.beginPath();
    ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
    ctx.closePath();
    if (info?.image) {
      ctx.clip();
      ctx.drawImage(info.image, c.x - r, c.y - r, r * 2, r * 2);
    } else {
      ctx.fillStyle = info?.color ?? "#888";
      ctx.fill();
    }
    ctx.restore();

    ctx.beginPath();
    ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
    ctx.lineWidth = speaking ? 3 : 2;
    ctx.strokeStyle = speaking ? "#2bac76" : user === this.app.me ? "#1264a3" : inHuddle ? "#2bac76" : "#fff";
    ctx.stroke();
    this.drawName(user, c, r, s, hovered);
  }

  /** Name below an avatar that reaches `r` below `c`. */
  private drawName(user: string, c: Point, r: number, s: number, hovered: boolean) {
    const ctx = this.ctx;
    if (this.zoom >= 0.75 || hovered) {
      const name = this.app.users.get(user)?.name ?? user;
      ctx.font = `700 ${Math.max(10, s * 0.42)}px Lato, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      const tw = ctx.measureText(name).width;
      ctx.fillStyle = "rgba(0,0,0,.6)";
      ctx.fillRect(c.x - tw / 2 - 4, c.y + r + 2, tw + 8, Math.max(12, s * 0.5) + 2);
      ctx.fillStyle = "#fff";
      ctx.fillText(name, c.x, c.y + r + 3);
      ctx.textAlign = "start";
    }
  }

  private drawMinimap(cam: Point, viewW: number, viewH: number) {
    const ctx = this.minimap.getContext("2d")!;
    const k = this.minimap.width / MAP_SIZE;
    ctx.clearRect(0, 0, this.minimap.width, this.minimap.height);
    for (const a of this.app.store.areas) {
      ctx.fillStyle = a.kind === "user" ? (this.app.users.get(a.key)?.color ?? "#888") : "#1264a3";
      ctx.fillRect(a.rect.x * k, a.rect.y * k, Math.max(1, a.rect.w * k), Math.max(1, a.rect.h * k));
    }
    for (const [user, m] of this.app.motions) {
      if (!this.app.isOnline(user)) continue;
      ctx.fillStyle = user === this.app.me ? "#e01e5a" : "#2bac76";
      ctx.fillRect(m.tile.x * k - 1.5, m.tile.y * k - 1.5, 3, 3);
    }
    ctx.strokeStyle = "rgba(29,155,209,.9)";
    ctx.strokeRect((cam.x - viewW / 2) * k, (cam.y - viewH / 2) * k, viewW * k, viewH * k);
  }
}

function hexAlpha(hex: string, a: number) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return `rgba(136,136,136,${a})`;
  const n = Number.parseInt(m[1]!, 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}

export function isDarkTheme() {
  if (document.body.classList.contains("sk-client-theme--dark")) return true;
  if (document.body.classList.contains("sk-client-theme--light")) return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}
