/**
 * Draws the pixelated map. In 2D: pictures, from back to front. In 3D: a flat ground, walls as
 * blocks, furniture as models or standing pictures, and people, with the camera and the sizes of
 * Pokémon Platinum.
 */
import { MAP_SIZE, STEPS_PER_SECOND } from "../shared/constants";
import { objects, walls, type Layout, type ObjectTile } from "../map/layout";
import type { Motion } from "../map/motion";
import { COS, SIN, T, type TiltedCamera } from "./camera";
import { billboard, ground, Painter, quad, type Mesh } from "./gl";
import { GroundPicture, SHADOW } from "./ground";
import type { Tileset } from "./tileset";

export const WALL_HEIGHT = 48;
/** Low while editing, to see and reach the tiles behind. */
const WALL_HEIGHT_EDITING = 10;
/** Sides of walls are a bit darker, so corners stay visible. */
const SIDE_LIGHT = 0.8;
/** In 2D: how thick walls look from above, in pixels. */
const WALL_TOP = 8;

export interface Person {
  motion: Motion;
  avatar: number;
  speaking: boolean;
}

interface Part {
  mesh: Mesh;
  texture: WebGLTexture;
  alpha: number;
}
interface Model {
  solid: Part[];
  glass: Part[];
  /** On the ground, under everything. */
  shadow: Part[];
  /** Distance from the middle of its tiles to where it stands. */
  front: number;
}

/** What is on the graphics card. Built again when the tileset changes or the card drops it. */
class Scene {
  readonly models = new Map<number, Model>();
  readonly avatars = new Map<ImageBitmap, WebGLTexture>();
  readonly people = new Map<number, Mesh>();
  readonly white: WebGLTexture;
  /** Round spots at people's feet. */
  readonly shadow: WebGLTexture;
  readonly speaking: WebGLTexture;
  readonly blobMesh: Mesh;
  readonly outside: Part;
  readonly ground: Mesh;
  groundTexture: WebGLTexture | null = null;
  /** Rows of the ground to upload again, null for all. */
  staleRows: Set<number> | null = null;
  walls: Part[] = [];
  wallsKey = "";

  constructor(
    readonly painter: Painter,
    readonly set: Tileset,
  ) {
    const spot = (color: string, radius: number) => {
      const c = document.createElement("canvas");
      c.width = c.height = 32;
      const ctx = c.getContext("2d")!;
      ctx.fillStyle = color;
      ctx.arc(16, 16, radius, 0, Math.PI * 2);
      ctx.fill();
      return painter.texture(c);
    };
    this.white = spot("#fff", 32);
    this.shadow = spot("#000", 15);
    this.speaking = spot("#2bac76", 15);
    this.blobMesh = painter.mesh(ground(-6, -3.5, 6, 3.5));
    const size = MAP_SIZE * T;
    const far = 100; // tiles of grass around the map
    this.outside = {
      mesh: painter.mesh(ground(-far * T, -far * T, size + far * T, size + far * T, [-far, -far, MAP_SIZE + far, MAP_SIZE + far])),
      texture: painter.texture(set.floors.get(0)!, ["repeat", "repeat"]),
      alpha: 1,
    };
    this.ground = painter.mesh(ground(0, 0, size, size));
  }

  model(o: ObjectTile): Model | undefined {
    const known = this.models.get(o.id);
    if (known) return known;
    const { painter, set } = this;
    const parts = set.models.get(o.id);
    const image = set.objects.get(o.id);
    const model: Model = { solid: [], glass: [], shadow: [], front: 0 };
    if (parts) {
      for (const p of parts) model[p.kind].push({ mesh: painter.mesh(p.vertices), texture: painter.texture(p.image, p.wrap), alpha: p.alpha });
    } else if (image) {
      const { width: w, height: h } = image;
      const texture = painter.texture(image);
      model.front = (o.h * T) / 2 - 1;
      model.solid.push({ mesh: painter.mesh(billboard(w, h)), texture, alpha: 1 });
      // Its shadow: the picture again, black, lying towards the back right.
      const x = h / 2;
      const z = (-h * 0.6) / SIN;
      model.shadow.push({ mesh: painter.mesh(quad([x - w / 2, 0, z], [x + w / 2, 0, z], [w / 2, 0, 0], [-w / 2, 0, 0], undefined, [0, 0, 0])), texture, alpha: 0.28 });
    } else return undefined;
    this.models.set(o.id, model);
    return model;
  }

  /** A wall tile is a block: its top has one color, and its open sides show the picture. */
  updateWalls(layout: Layout, height: number) {
    const key = `${layout.version} ${height}`;
    if (key === this.wallsKey) return;
    this.wallsKey = key;
    for (const w of this.walls) this.painter.deleteMesh(w.mesh);
    const top: number[] = [];
    const sides = new Map<number, number[]>();
    const n = Number.parseInt(this.set.wallTop.slice(1), 16);
    const color: [number, number, number] = [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
    layout.ground.forEach((id, i) => {
      const image = walls.has(id) && this.set.walls.get(id);
      if (!image) return;
      const x = i % MAP_SIZE;
      const y = Math.floor(i / MAP_SIZE);
      const [x0, x1, z0, z1] = [x * T, x * T + T, y * T, y * T + T];
      top.push(...quad([x0, height, z0], [x1, height, z0], [x1, height, z1], [x0, height, z1], undefined, color));
      const open = (dx: number, dy: number) => !walls.has(layout.get("ground", { x: x + dx, y: y + dy }));
      const out = sides.get(id) ?? [];
      sides.set(id, out);
      const face = (ax: number, az: number, bx: number, bz: number, along: number, light: number) => {
        const u = image.width > T ? (along & 1) / 2 : 0;
        out.push(...quad([ax, height, az], [bx, height, bz], [bx, 0, bz], [ax, 0, az], [u, 0, u + T / image.width, 1], [light, light, light]));
      };
      if (open(0, 1)) face(x0, z1, x1, z1, x, 1);
      if (open(-1, 0)) face(x0, z0, x0, z1, y, SIDE_LIGHT);
      if (open(1, 0)) face(x1, z1, x1, z0, -y, SIDE_LIGHT);
    });
    this.walls = [{ mesh: this.painter.mesh(top), texture: this.white, alpha: 1 }];
    for (const [id, vertices] of sides) this.walls.push({ mesh: this.painter.mesh(vertices), texture: this.wallTexture(id), alpha: 1 });
  }

  private wallTextures = new Map<number, WebGLTexture>();
  private wallTexture(id: number): WebGLTexture {
    const t = this.wallTextures.get(id) ?? this.painter.texture(this.set.walls.get(id)!);
    this.wallTextures.set(id, t);
    return t;
  }

  avatar(sheet: ImageBitmap): WebGLTexture {
    const t = this.avatars.get(sheet) ?? this.painter.texture(sheet);
    this.avatars.set(sheet, t);
    return t;
  }

  person(size: number): Mesh {
    const m = this.people.get(size) ?? this.painter.mesh(billboard(size, size));
    this.people.set(size, m);
    return m;
  }
}

export class PixelRenderer {
  tileset: Tileset | null = null;
  private scene: Scene | null = null;
  private ground = new GroundPicture();
  /** Dark silhouettes of furniture, its shadows in 2D. */
  private silhouettes = new WeakMap<ImageBitmap, HTMLCanvasElement>();
  /** Row of the avatar sheet each person faces: down, left, right, up. */
  private facing = new WeakMap<Motion, number>();

  private updateGround(layout: Layout, set: Tileset) {
    const rows = this.ground.update(layout, set);
    const { scene } = this;
    if (!scene) return;
    if (!rows) scene.staleRows = null;
    else for (const y of rows) scene.staleRows?.add(y);
  }

  private uploadGround(scene: Scene) {
    const { painter, staleRows } = scene;
    const { gl } = painter;
    if (!staleRows) scene.groundTexture = painter.texture(this.ground.canvas);
    else if (staleRows.size > 0) {
      const ctx = this.ground.canvas.getContext("2d")!;
      gl.bindTexture(gl.TEXTURE_2D, scene.groundTexture);
      for (const y of staleRows) {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y * T, gl.RGBA, gl.UNSIGNED_BYTE, ctx.getImageData(0, y * T, MAP_SIZE * T, T));
      }
    }
    scene.staleRows = new Set();
  }

  /** `cam` is the tile at the center of the view, `s` the size of a tile. */
  draw2D(ctx: CanvasRenderingContext2D, layout: Layout, people: Person[], cam: { x: number; y: number }, s: number, w: number, h: number, dpr: number, now: number) {
    const set = this.tileset;
    if (!set) return;
    this.updateGround(layout, set);
    const snap = (v: number) => Math.round(v * dpr) / dpr;
    const left = snap(w / 2 - cam.x * s);
    const top = snap(h / 2 - cam.y * s);
    const k = s / T;
    const isWall = (x: number, y: number) => walls.has(layout.get("ground", { x, y }));
    ctx.imageSmoothingEnabled = false;

    const x0 = Math.max(0, Math.floor(-left / s));
    const y0 = Math.max(0, Math.floor(-top / s));
    const x1 = Math.min(MAP_SIZE, Math.ceil((w - left) / s));
    const y1 = Math.min(MAP_SIZE, Math.ceil((h - top) / s));
    if (x1 > x0 && y1 > y0) {
      ctx.drawImage(this.ground.canvas, x0 * T, y0 * T, (x1 - x0) * T, (y1 - y0) * T, left + x0 * s, top + y0 * s, (x1 - x0) * s, (y1 - y0) * s);
    }

    // Walls and furniture in view. What is tall or wide reaches into it from outside.
    const seen: { row: number; x: number; y: number; px: number; py: number; wall?: ImageBitmap; image?: ImageBitmap; middle: number }[] = [];
    for (let y = y0; y < Math.min(MAP_SIZE, y1 + 4); y++) {
      for (let x = Math.max(0, x0 - 4); x < Math.min(MAP_SIZE, x1 + 1); x++) {
        const wall = set.walls.get(layout.get("ground", { x, y }));
        const o = objects.get(layout.get("objects", { x, y }));
        const image = o && set.objects.get(o.id);
        // Seats go behind everyone on them, also on their back end.
        const row = o?.seat ? y - o.h + 1 : y;
        if (wall || image) seen.push({ row, x, y, px: left + x * s, py: top + y * s, wall, image, middle: left + (x + (o?.w ?? 0) / 2) * s });
      }
    }

    seen.sort((a, b) => a.row - b.row);

    // Shadows go on the ground, under everything that stands on it. The light comes from the front left.
    const wallShadow = new Path2D(); // one shape, so overlaps don't get darker
    for (const { x, y, px, py, wall, image, middle } of seen) {
      if (wall) {
        if (!isWall(x, y + 1)) wallShadow.rect(px, py + s, s, 3 * k);
        if (!isWall(x + 1, y)) {
          // Clockwise like the rectangle, or their overlap would be left out.
          wallShadow.moveTo(px + s, py + s);
          wallShadow.lineTo(px + s, py - 10 * k);
          wallShadow.lineTo(px + s + 10 * k, py - 10 * k);
          wallShadow.lineTo(px + s + 10 * k, py + s - 10 * k);
          wallShadow.closePath();
        }
      }
      if (image) this.castShadow(ctx, image, middle, py + s, k);
    }
    ctx.fillStyle = SHADOW;
    ctx.fill(wallShadow);
    const byRow = new Map<number, ReturnType<PixelRenderer["pose"]>[]>();
    for (const p of people) {
      const pose = this.pose(layout, p, now);
      const row = Math.ceil(pose.z / T - 0.5);
      byRow.set(row, [...(byRow.get(row) ?? []), pose]);
      if (pose.height > 0 && !p.speaking) continue;
      ctx.fillStyle = p.speaking ? "rgba(43,172,118,.7)" : SHADOW;
      ctx.beginPath();
      ctx.ellipse(left + pose.x * k, top + pose.z * k + 6.5 * k, 6 * k, 2.5 * k, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    let next = 0;
    for (let row = y0 - 2; row < Math.min(MAP_SIZE, y1 + 4); row++) {
      for (; seen[next]?.row === row; next++) {
        const { x, y, px, py, wall, image, middle } = seen[next]!;
        if (wall) {
          const front = !isWall(x, y + 1);
          if (front) ctx.drawImage(wall, wall.width > T ? (x % 2) * T : 0, 0, T, 2 * T, px, py - s, s, 2 * s);
          // The top: one step higher than its face, with light edges.
          const topAt = py - s - WALL_TOP * k;
          const depth = front ? WALL_TOP * k : s + WALL_TOP * k;
          ctx.fillStyle = set.wallTop;
          ctx.fillRect(px, topAt, s, depth);
          ctx.fillStyle = "rgba(255,255,255,.28)";
          if (front) ctx.fillRect(px, topAt + depth - k, s, k);
          if (!isWall(x, y - 1)) ctx.fillRect(px, topAt, s, k);
          if (!isWall(x - 1, y)) ctx.fillRect(px, topAt, k, depth);
          if (!isWall(x + 1, y)) ctx.fillRect(px + s - k, topAt, k, depth);
        }
        if (image) ctx.drawImage(image, snap(middle - (image.width * k) / 2), py + s - image.height * k, image.width * k, image.height * k);
      }
      for (const p of byRow.get(row) ?? []) {
        const sheet = set.avatars[p.avatar % set.avatars.length];
        if (!sheet) continue;
        const size = sheet.width / 4;
        const bottom = top + (p.z + T / 2 - p.height * COS) * k;
        ctx.drawImage(sheet, p.frame * size, p.row * size, size, size, snap(left + p.x * k - (size * k) / 2), snap(bottom - size * k), size * k, size * k);
      }
    }
    ctx.imageSmoothingEnabled = true;
  }

  /** A picture's shadow, lying on the ground from the bottom of the picture to the back right. */
  private castShadow(ctx: CanvasRenderingContext2D, image: ImageBitmap, middle: number, bottom: number, k: number) {
    let dark = this.silhouettes.get(image);
    if (!dark) {
      dark = document.createElement("canvas");
      dark.width = image.width;
      dark.height = image.height;
      const c = dark.getContext("2d")!;
      c.drawImage(image, 0, 0);
      c.globalCompositeOperation = "source-in";
      c.fillStyle = SHADOW;
      c.fillRect(0, 0, image.width, image.height);
      this.silhouettes.set(image, dark);
    }
    ctx.save();
    ctx.translate(middle, bottom);
    ctx.transform(k, 0, -0.5 * k, 0.6 * k, 0, 0);
    ctx.drawImage(dark, -image.width / 2, -image.height);
    ctx.restore();
  }

  /** Throws if the browser can't do 3D. */
  draw3D(ctx: CanvasRenderingContext2D, layout: Layout, people: Person[], camera: TiltedCamera, dpr: number, now: number, editing: boolean) {
    const set = this.tileset;
    if (!set) return;
    if (!this.scene || this.scene.set !== set || this.scene.painter.gl.isContextLost()) {
      const old = this.scene?.painter;
      // Let go of the old one now: browsers only allow a few at a time.
      old?.gl.getExtension("WEBGL_lose_context")?.loseContext();
      this.scene = new Scene(new Painter(), set);
    }
    const { scene } = this;
    const { painter } = scene;
    this.updateGround(layout, set);
    this.uploadGround(scene);
    scene.updateWalls(layout, editing ? WALL_HEIGHT_EDITING : WALL_HEIGHT);

    painter.begin(camera, dpr);
    painter.depth(false);
    painter.draw(scene.outside.mesh, scene.outside.texture);
    // Smoothing would let the grass under walls show at their base, so only when zoomed out.
    const { gl } = painter;
    gl.bindTexture(gl.TEXTURE_2D, scene.groundTexture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, camera.zoom * dpr < 1 ? gl.LINEAR : gl.NEAREST);
    painter.draw(scene.ground, scene.groundTexture!);

    // Furniture in view. What is tall or wide reaches into it from outside.
    const a = camera.unproject({ x: 0, y: 0 });
    const b = camera.unproject({ x: camera.w, y: camera.h });
    const right = camera.unproject({ x: camera.w, y: 0 }).x;
    const things: { model: Model; at: [number, number, number]; back: [number, number] }[] = [];
    for (let y = Math.max(0, Math.floor(a.y)); y < Math.min(MAP_SIZE, b.y + 6); y++) {
      for (let x = Math.max(0, Math.floor(a.x) - 4); x < Math.min(MAP_SIZE, right + 1); x++) {
        const o = objects.get(layout.get("objects", { x, y }));
        const model = o && scene.model(o);
        if (model) things.push({ model, at: [(x + o.w / 2) * T, 0, (y + 1 - o.h / 2) * T + model.front], back: [(y + 1 - o.h) * T + 1, o.seat ? (y + 2 - o.h) * T - 3 : 1e6] });
      }
    }
    for (const t of things) for (const p of t.model.shadow) painter.draw(p.mesh, p.texture, t.at, { alpha: p.alpha });

    const shown = people.map((p) => this.pose(layout, p, now)).sort((p, q) => p.z - q.z);
    for (const p of shown) {
      if (p.height > 0) continue; // sitting
      painter.draw(scene.blobMesh, p.speaking ? scene.speaking : scene.shadow, [p.x, 0, p.z + 5], { alpha: p.speaking ? 0.7 : 0.28 });
    }

    painter.depth(true);
    for (const w of scene.walls) painter.draw(w.mesh, w.texture);
    for (const t of things) for (const p of t.model.solid) painter.draw(p.mesh, p.texture, t.at, { alpha: p.alpha, back: t.back });
    for (const p of shown) {
      const sheet = set.avatars[p.avatar % set.avatars.length];
      if (!sheet) continue;
      painter.draw(scene.person(sheet.width / 4), scene.avatar(sheet), [p.x, p.height, p.z + 6], {
        back: [p.front, 1e6],
        flat: true,
        crop: [p.frame / 4, p.row / 4, 1 / 4, 1 / 4],
      });
    }
    for (const t of things) for (const p of t.model.glass) painter.draw(p.mesh, p.texture, t.at, { alpha: p.alpha, back: t.back });

    ctx.drawImage(painter.canvas, 0, 0, camera.w, camera.h);
  }

  /** Where a person is, in world units, and which picture shows them. */
  private pose(layout: Layout, p: Person, now: number) {
    const { motion } = p;
    const at = motion.draw(now);
    const next = motion.path[0];
    if (next) {
      const dx = next.x - motion.tile.x;
      const dy = next.y - motion.tile.y;
      this.facing.set(motion, dx < 0 ? 1 : dx > 0 ? 2 : dy < 0 ? 3 : 0);
    }
    // Climb onto and off seats little by little, along the step.
    const seat = (q: { x: number; y: number }) => (layout.objectAt(q)?.tile.seat ?? 0) / COS;
    const from = seat(motion.tile);
    const to = next ? seat(next) : from;
    const done = next ? Math.max(Math.abs(at.x - motion.tile.x), Math.abs(at.y - motion.tile.y)) : 0;
    // Covered by what is in the rows in front of them, but not by the seat they are on (see `back`).
    const front = Math.max(Math.floor(at.y), from ? motion.tile.y : 0, to && next ? next.y : 0);
    return {
      avatar: p.avatar,
      speaking: p.speaking,
      x: (at.x + 0.5) * T,
      z: (at.y + 0.5) * T,
      height: from + (to - from) * done,
      front: (front + 1) * T - 0.1,
      frame: next ? Math.floor((now / 1000) * STEPS_PER_SECOND) % 4 : 0,
      row: this.facing.get(motion) ?? 0,
    };
  }
}
