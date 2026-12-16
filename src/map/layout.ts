/**
 * The tiles of the map: two grids of tile numbers (see tiles.json), saved as text.
 * - ground: floors and walls. 0 is grass.
 * - objects: furniture, at the bottom-left tile it covers. 0 is nothing.
 */
import { MAP_SIZE } from "../shared/constants";
import { inMap, rectContains, rectInMap, type Point, type Rect } from "./geometry";
import tiles from "./tiles.json";

export interface ObjectTile {
  id: number;
  name: string;
  w: number;
  h: number;
  seat?: number;
}

export type Layer = "ground" | "objects";
export const LAYERS: readonly Layer[] = ["ground", "objects"];
export interface Cell extends Point {
  layer: Layer;
  value: number;
}

export const floors = new Map(tiles.floors.map((t) => [t.id, t]));
/** Indoor floors, drawn a step above the ground outside. */
export const raised = new Set(tiles.floors.filter((t) => t.raised).map((t) => t.id));
/** Floors that keep their own edge on top of other floors. */
export const rugs = new Set(tiles.floors.filter((t) => t.rug).map((t) => t.id));
export const walls = new Map(tiles.walls.map((t) => [t.id, t]));
export const objects = new Map((tiles.objects as ObjectTile[]).map((t) => [t.id, t]));

/** Only letters and digits: canvases treat other characters as formatting. */
const DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const PREFIX: Record<Layer, string> = { ground: "F", objects: "O" };
const ROW_RE = new RegExp(`^([FO])(\\d{3})([0-9A-Za-z]{${MAP_SIZE * 2}})$`);

const index = (p: Point) => p.y * MAP_SIZE + p.x;

export class Layout {
  readonly ground = new Uint16Array(MAP_SIZE * MAP_SIZE);
  readonly objects = new Uint16Array(MAP_SIZE * MAP_SIZE);
  /** Goes up on every change, so views know when to redraw. */
  version = 0;
  private solid = new Uint8Array(MAP_SIZE * MAP_SIZE);
  /** Object covering each tile: its position + 1. */
  private covered = new Uint32Array(MAP_SIZE * MAP_SIZE);

  get(layer: Layer, p: Point): number {
    return inMap(p) ? this[layer][index(p)]! : 0;
  }

  set(cells: Cell[]) {
    for (const c of cells) if (inMap(c)) this[c.layer][index(c)] = c.value;
    this.changed();
  }

  /** Text of a row: layer, row number, then two characters per tile. */
  row(layer: Layer, y: number): string {
    let out = PREFIX[layer] + String(y).padStart(3, "0");
    for (let x = 0; x < MAP_SIZE; x++) {
      const v = this[layer][y * MAP_SIZE + x]!;
      out += DIGITS[Math.floor(v / 62)]! + DIGITS[v % 62]!;
    }
    return out;
  }

  /** Which row a line holds, such as F007, or null if it isn't a valid one. */
  static rowId(line: string): string | null {
    const m = ROW_RE.exec(line.trim());
    return m && +m[2]! < MAP_SIZE ? m[1]! + m[2]! : null;
  }

  /** Replaces everything. Rows that are missing or unreadable are empty. */
  load(lines: string[]) {
    this.ground.fill(0);
    this.objects.fill(0);
    for (const line of lines) {
      const m = ROW_RE.exec(line.trim());
      if (!m || +m[2]! >= MAP_SIZE) continue;
      const grid = m[1] === "F" ? this.ground : this.objects;
      for (let x = 0; x < MAP_SIZE; x++) {
        grid[+m[2]! * MAP_SIZE + x] = DIGITS.indexOf(m[3]![x * 2]!) * 62 + DIGITS.indexOf(m[3]![x * 2 + 1]!);
      }
    }
    this.changed();
  }

  private changed() {
    this.solid.fill(0);
    this.covered.fill(0);
    for (let i = 0; i < this.ground.length; i++) {
      if (walls.has(this.ground[i]!)) this.solid[i] = 1;
      const o = objects.get(this.objects[i]!);
      if (!o) continue;
      const x = i % MAP_SIZE;
      for (let dy = 0; dy < o.h; dy++) {
        for (let dx = 0; dx < o.w && x + dx < MAP_SIZE; dx++) {
          const j = i - dy * MAP_SIZE + dx;
          if (j < 0) continue;
          this.covered[j] = i + 1;
          if (!o.seat) this.solid[j] = 1;
        }
      }
    }
    this.version++;
  }

  /** Can't be walked on. An arrow function, to pass to the pathfinder. */
  blocked = (p: Point): boolean => !inMap(p) || this.solid[index(p)] === 1;

  /** Object covering a tile, and the tile it is stored at. */
  objectAt(p: Point): { tile: ObjectTile; at: Point } | undefined {
    const i = inMap(p) ? this.covered[index(p)]! - 1 : -1;
    const tile = i >= 0 ? objects.get(this.objects[i]!) : undefined;
    return tile && { tile, at: { x: i % MAP_SIZE, y: Math.floor(i / MAP_SIZE) } };
  }

  /** Closest walkable tile to `p`, `p` itself if it is free. */
  nearestFree(p: Point): Point {
    for (let d = 0; d < MAP_SIZE; d++) {
      for (let dy = -d; dy <= d; dy++) {
        for (let dx = -d; dx <= d; dx += Math.abs(dy) === d ? 1 : Math.max(1, 2 * d)) {
          const q = { x: p.x + dx, y: p.y + dy };
          if (!this.blocked(q)) return q;
        }
      }
    }
    return p;
  }

  isEmpty(r: Rect): boolean {
    return !cellsOf(r).some((p) => this.get("ground", p) || this.get("objects", p));
  }

  /** Cells that put an object down, removing the ones in its way. Null if it would be on a wall or off the map. */
  place(id: number, at: Point): Cell[] | null {
    const o = objects.get(id);
    if (!o) return null;
    const area = { x: at.x, y: at.y - o.h + 1, w: o.w, h: o.h };
    const covers = cellsOf(area);
    if (!covers.every((p) => inMap(p) && !walls.has(this.get("ground", p)))) return null;
    return [...this.clearObjects(covers), { ...at, layer: "objects", value: id }];
  }

  clearObjects(points: Point[]): Cell[] {
    return points.flatMap((p) => {
      const o = this.objectAt(p);
      return o ? [{ ...o.at, layer: "objects" as const, value: 0 }] : [];
    });
  }

  /**
   * Cells that move a room's tiles along with it. When it grows, its back wall and floor are
   * extended; when it shrinks, what no longer fits is removed. `to` = null clears the room.
   */
  moveRoom(from: Rect, to: Rect | null): Cell[] {
    const out: Cell[] = [];
    for (const p of cellsOf(from)) for (const layer of LAYERS) if (this.get(layer, p)) out.push({ ...p, layer, value: 0 });
    if (!to || out.length === 0) return out;
    for (const p of cellsOf(to)) {
      const dx = p.x - to.x;
      const dy = p.y - to.y;
      const old = { x: from.x + dx, y: from.y + dy };
      const kept = rectContains(from, old);
      // Outside the old room, repeat the nearest tile of its last column and row.
      const edge = { x: from.x + Math.min(dx, from.w - 1), y: from.y + Math.min(dy, from.h - 1) };
      out.push({ ...p, layer: "ground", value: this.get("ground", edge) });
      const id = kept ? this.get("objects", old) : 0;
      const o = objects.get(id);
      const fits = o && dx + o.w <= to.w && dy - o.h + 1 >= 0;
      out.push({ ...p, layer: "objects", value: fits ? id : 0 });
    }
    return out;
  }
}

export function cellsOf(r: Rect): Point[] {
  const out: Point[] = [];
  for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) out.push({ x, y });
  return out;
}

// ---------------------------------------------------------------- new rooms

/**
 * Room designs. Furniture is anchored so it works at any size: `wall` goes along the back wall from
 * the left, `corners` in the two front corners, and `middle` in the center when there is room for
 * it and for walking around it ([name, x, y] from its top-left tile).
 */
interface Design {
  wall: string;
  floor: string;
  carpet?: string;
  back: string[];
  corners: string[];
  middle: [string, number, number][];
}

const DESIGNS: Design[] = [
  { wall: "wallpaper_blue", floor: "planks_light", carpet: "carpet_red", back: ["computer_desk", "plant_big", "bookshelf", "server"], corners: ["plant_small"], middle: [["stool_red", 0, 1], ["table_2x2", 1, 1], ["stool_red", 3, 1]] },
  { wall: "red_brick", floor: "tiles_white", back: ["computer_desk", "fridge", "stove", "vending_machine", "drawers"], corners: ["trashcan_green"], middle: [["table_2x1", 1, 0], ["stool_blue", 1, 1], ["stool_blue", 2, 1]] },
  { wall: "wood_panel", floor: "planks_dark", carpet: "carpet_blue", back: ["tv_blue", "topiary", "bookshelf", "drawers"], corners: ["flower_vase", "plant_small"], middle: [["table_glass", 1, 0], ["sofa_blue", 1, 2]] },
  { wall: "plaster_yellow", floor: "carpet_blue", back: ["bookshelf", "plant_red_flowers", "computer_desk", "bookshelf"], corners: ["tulips"], middle: [["stool_yellow", 0, 0], ["table_2x1", 1, 0], ["stool_yellow", 3, 0]] },
  { wall: "panel_blue", floor: "stone_blue", back: ["server", "computer_desk", "computer_terminal", "server"], corners: ["trashcan_blue"], middle: [["computer_desk", 1, 0], ["stool_wood", 1, 1], ["stool_wood", 2, 1]] },
];

const idOf = (list: Iterable<{ id: number; name: string }>, name: string) => {
  for (const t of list) if (t.name === name) return t.id;
  throw new Error(`No tile called ${name}`);
};

/** Tiles of a new room, with a random design. The room's center and front stay free to walk. */
export function furnish(r: Rect, rng: () => number = Math.random): Cell[] {
  if (!rectInMap(r)) return [];
  const design = DESIGNS[Math.floor(rng() * DESIGNS.length)]!;
  const wall = idOf(walls.values(), design.wall);
  const floor = idOf(floors.values(), design.floor);
  const out: Cell[] = cellsOf(r).map((p) => ({ ...p, layer: "ground", value: p.y === r.y ? wall : floor }));
  const put = (name: string, x: number, y: number) =>
    out.push({ x: r.x + x, y: r.y + y, layer: "objects", value: idOf(objects.values(), name) });
  const size = (name: string) => objects.get(idOf(objects.values(), name))!;

  // Along the back wall, one tile apart.
  let x = 0;
  for (const name of design.back) {
    const o = size(name);
    if (x + o.w > r.w || r.h < 4) break;
    put(name, x, o.h);
    x += o.w + 1;
  }
  if (r.w >= 5 && r.h >= 5) {
    design.corners.forEach((name, i) => put(name, i === 0 ? r.w - 1 : 0, r.h - 1));
  }
  if (r.w >= 7 && r.h >= 8) {
    const left = Math.floor((r.w - 4) / 2);
    const top = Math.floor(r.h / 2);
    if (design.carpet) {
      const value = idOf(floors.values(), design.carpet);
      for (const p of cellsOf({ x: r.x + left - 1, y: r.y + top - 1, w: 6, h: 5 })) if (rectContains(r, p)) out.push({ ...p, layer: "ground", value });
    }
    for (const [name, dx, dy] of design.middle) put(name, left + dx, top + dy + size(name).h - 1);
  }
  return out;
}
