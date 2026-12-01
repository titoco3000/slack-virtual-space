/**
 * The Map view: canvas renderer, camera, movement input and edit mode.
 */
import type { App } from "../app";
import { areaZone } from "../huddle/rules";
import { clampToMap, type Point, type Rect } from "../map/geometry";
import { CHANNEL_AREA_MIN, MAP_SIZE } from "../shared/constants";
import type { Area } from "../state/store";
import { EditPanel } from "./editor";

const TILE = 24;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 2;

const KEYS: Record<string, [number, number]> = {
  ArrowUp: [0, -1], KeyW: [0, -1],
  ArrowDown: [0, 1], KeyS: [0, 1],
  ArrowLeft: [-1, 0], KeyA: [-1, 0],
  ArrowRight: [1, 0], KeyD: [1, 0],
};

type Drag =
  | { kind: "pan"; start: Point; offset: Point; moved: boolean }
  | { kind: "move-area"; area: Area; grab: Point; rect: Rect }
  | { kind: "resize-area"; area: Area; rect: Rect }
  | { kind: "draw-area"; channel: string; name: string; start: Point; rect: Rect };

export class MapView {
  readonly root = document.createElement("div");
  private canvas = document.createElement("canvas");
  private ctx = this.canvas.getContext("2d")!;
  private minimap = document.createElement("canvas");
  private status = document.createElement("div");
  private pencil = document.createElement("button");
  private panel: EditPanel;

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

  constructor(private readonly app: App) {
    this.root.className = "vs-view";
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
    btn("⌖", "Center on me", () => (this.offset = { x: 0, y: 0 }));
    this.pencil = btn("✎", "Edit areas", () => this.setEditing(!this.editing));

    this.panel = new EditPanel(app, this);
    this.root.append(this.canvas, this.status, toolbar, this.panel.el, this.minimap);
    document.body.append(this.root);

    this.bindInput();
    app.onChange(() => (this.status.textContent = app.status));
    requestAnimationFrame(this.frame);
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
    this.pencil.classList.toggle("vs-on", on);
    this.canvas.classList.toggle("vs-edit", on);
    if (!on) {
      this.selected = null;
      this.placing = null;
      this.drag = null;
    }
    this.panel.render();
  }

  private setZoom(z: number) {
    this.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
  }

  private get scale() {
    return TILE * this.zoom;
  }

  private camera(now: number): Point {
    const me = this.app.myMotion?.draw(now) ?? { x: MAP_SIZE / 2, y: MAP_SIZE / 2 };
    return { x: me.x + 0.5 + this.offset.x, y: me.y + 0.5 + this.offset.y };
  }

  private tileAt(clientX: number, clientY: number): Point {
    const r = this.canvas.getBoundingClientRect();
    const cam = this.camera(performance.now());
    return {
      x: Math.floor(cam.x + (clientX - r.left - r.width / 2) / this.scale),
      y: Math.floor(cam.y + (clientY - r.top - r.height / 2) / this.scale),
    };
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
      if (this.placing) {
        const rect = { x: t.x, y: t.y, w: 1, h: 1 };
        this.drag = { kind: "draw-area", ...this.placing, start: t, rect };
        return;
      }
      const area = this.app.store.areaAt(t);
      const editable = area && (area.kind === "channel" || area.key === this.app.me);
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
    if (d.kind === "pan") {
      const dx = e.clientX - d.start.x;
      const dy = e.clientY - d.start.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) d.moved = true;
      if (d.moved) this.offset = { x: d.offset.x - dx / this.scale, y: d.offset.y - dy / this.scale };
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
        this.app.walkTo(this.tileAt(e.clientX, e.clientY));
      }
    } else if (d.kind === "move-area" || d.kind === "resize-area") {
      const same = d.rect.x === d.area.rect.x && d.rect.y === d.area.rect.y && d.rect.w === d.area.rect.w && d.rect.h === d.area.rect.h;
      if (same) return;
      if (d.area.kind === "user") void save(this.app.moveOwnArea(d.rect));
      else void save(this.app.saveChannelArea(d.area.key, d.rect));
    } else if (d.kind === "draw-area") {
      this.placing = null;
      this.selected = d.channel;
      void save(this.app.saveChannelArea(d.channel, d.rect, d.name)).then(() => this.panel.render());
      this.panel.render();
    }
  }

  flash(msg: string) {
    this.status.textContent = msg;
    setTimeout(() => (this.status.textContent = this.app.status), 4000);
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
    const cam = this.camera(now);
    const toScreen = (p: Point): Point => ({ x: (p.x - cam.x) * s + w / 2, y: (p.y - cam.y) * s + h / 2 });

    // Floor and grid.
    ctx.fillStyle = color("--vs-floor");
    ctx.fillRect(0, 0, w, h);
    const x0 = Math.max(0, Math.floor(cam.x - w / 2 / s));
    const y0 = Math.max(0, Math.floor(cam.y - h / 2 / s));
    const x1 = Math.min(MAP_SIZE, Math.ceil(cam.x + w / 2 / s));
    const y1 = Math.min(MAP_SIZE, Math.ceil(cam.y + h / 2 / s));
    const tl = toScreen({ x: 0, y: 0 });
    const br = toScreen({ x: MAP_SIZE, y: MAP_SIZE });
    ctx.fillStyle = "rgba(0,0,0,.25)";
    if (tl.x > 0) ctx.fillRect(0, 0, tl.x, h);
    if (tl.y > 0) ctx.fillRect(0, 0, w, tl.y);
    if (br.x < w) ctx.fillRect(br.x, 0, w - br.x, h);
    if (br.y < h) ctx.fillRect(0, br.y, w, h - br.y);
    if (this.zoom >= 0.5) {
      ctx.strokeStyle = color("--vs-grid");
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = x0; x <= x1; x++) {
        const sx = Math.round(toScreen({ x, y: 0 }).x) + 0.5;
        ctx.moveTo(sx, Math.max(0, tl.y));
        ctx.lineTo(sx, Math.min(h, br.y));
      }
      for (let y = y0; y <= y1; y++) {
        const sy = Math.round(toScreen({ x: 0, y }).y) + 0.5;
        ctx.moveTo(Math.max(0, tl.x), sy);
        ctx.lineTo(Math.min(w, br.x), sy);
      }
      ctx.stroke();
    }

    // Areas.
    const huddles = this.app.tracker.active();
    const zoneChannel = new Map<string, string>();
    for (const c of this.app.store.claims.values()) zoneChannel.set(c.zone, c.channel);
    const dragged = this.drag && this.drag.kind !== "pan" && this.drag.kind !== "draw-area" ? this.drag.area.key : null;
    for (const a of this.app.store.areas) {
      if (a.key === dragged) continue;
      const zone = areaZone(a);
      const ch = a.kind === "channel" ? a.key : zoneChannel.get(zone);
      const live = ch ? huddles.get(ch) : undefined;
      this.drawArea(a, a.rect, toScreen, now, live?.participants.length ?? 0);
    }

    // Area being edited.
    const d = this.drag;
    if (d && d.kind !== "pan") {
      const key = d.kind === "draw-area" ? d.channel : d.area.key;
      const kind = d.kind === "draw-area" ? "channel" : d.area.kind;
      const ok = this.app.canPlace(key, kind, d.rect);
      const p = toScreen(d.rect);
      ctx.fillStyle = ok ? "rgba(43,172,118,.25)" : "rgba(224,30,90,.25)";
      ctx.strokeStyle = ok ? "#2bac76" : "#e01e5a";
      ctx.lineWidth = 2;
      ctx.fillRect(p.x, p.y, d.rect.w * s, d.rect.h * s);
      ctx.strokeRect(p.x, p.y, d.rect.w * s, d.rect.h * s);
    } else if (this.editing && this.placing && this.hover) {
      const p = toScreen(this.hover);
      ctx.strokeStyle = color("--vs-accent");
      ctx.strokeRect(p.x, p.y, s, s);
    }

    // Own path preview.
    const mine = this.app.myMotion;
    if (mine && mine.path.length > 1) {
      ctx.fillStyle = color("--vs-accent");
      for (const step of mine.path) {
        const p = toScreen({ x: step.x + 0.5, y: step.y + 0.5 });
        if (p.x < -s || p.y < -s || p.x > w + s || p.y > h + s) continue;
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(1.5, s * 0.08), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Avatars.
    const speaking = this.app.chime.state?.speaking ?? new Set<string>();
    const inMyHuddle = this.app.chime.state?.attendees ?? new Set<string>();
    for (const [user, motion] of this.app.motions) {
      if (!this.app.isOnline(user)) continue;
      const pos = motion.draw(now);
      const c = toScreen({ x: pos.x + 0.5, y: pos.y + 0.5 });
      if (c.x < -s || c.y < -s || c.x > w + s || c.y > h + s) continue;
      const hovered = !!this.hover && this.hover.x === motion.tile.x && this.hover.y === motion.tile.y;
      this.drawAvatar(user, c, s, speaking.has(user), inMyHuddle.has(user), hovered);
    }

    this.drawMinimap(cam, w / s, h / s);
  };

  private drawArea(a: Area, r: Rect, toScreen: (p: Point) => Point, now: number, inHuddle: number) {
    const ctx = this.ctx;
    const s = this.scale;
    const p = toScreen(r);
    const ww = r.w * s;
    const hh = r.h * s;
    const isMine = a.key === this.app.me;
    const base = a.kind === "user" ? (this.app.users.get(a.key)?.color ?? "#888888") : "#1264a3";
    ctx.fillStyle = hexAlpha(base, a.kind === "user" ? 0.18 : 0.12);
    ctx.fillRect(p.x, p.y, ww, hh);
    ctx.lineWidth = this.selected === a.key ? 3 : isMine ? 2 : 1;
    ctx.strokeStyle = hexAlpha(base, 0.8);
    if (inHuddle > 0) {
      const pulse = 0.5 + 0.5 * Math.sin(now / 300);
      ctx.strokeStyle = `rgba(43,172,118,${0.5 + pulse * 0.5})`;
      ctx.lineWidth = 3;
    }
    ctx.strokeRect(p.x, p.y, ww, hh);

    if (this.zoom >= 0.4) {
      const locked = a.kind === "channel" && this.app.locked.has(a.key) ? " 🔒" : "";
      const count = inHuddle > 0 ? `  🎧 ${inHuddle}` : "";
      ctx.font = `700 ${Math.max(10, Math.min(14, s * 0.5))}px Lato, sans-serif`;
      ctx.fillStyle = hexAlpha(base, 1);
      ctx.textBaseline = "top";
      ctx.fillText(`${this.app.areaName(a)}${locked}${count}`, p.x + 4, p.y + 4, Math.max(ww - 8, 40));
    }
    if (this.editing && a.kind === "channel" && this.selected === a.key) {
      ctx.fillStyle = "#1264a3";
      ctx.fillRect(p.x + ww - s * 0.4, p.y + hh - s * 0.4, s * 0.4, s * 0.4);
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

    if (this.zoom >= 0.75 || hovered) {
      const name = info?.name ?? user;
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

function isDarkTheme() {
  const bg = getComputedStyle(document.body).backgroundColor;
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(bg);
  if (!m) return window.matchMedia("(prefers-color-scheme: dark)").matches;
  const [r, g, b] = [+m[1]!, +m[2]!, +m[3]!];
  return 0.299 * r + 0.587 * g + 0.114 * b < 128;
}
