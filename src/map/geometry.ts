import { LEGACY_MAP_SIZE, MAP_SIZE } from "../shared/constants";

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Where an avatar looks. North is up. */
export type Facing = "N" | "S" | "E" | "W";
/** One tile in each direction. */
export const AHEAD: Record<Facing, Point> = { N: { x: 0, y: -1 }, S: { x: 0, y: 1 }, E: { x: 1, y: 0 }, W: { x: -1, y: 0 } };

/** Where to look when going that way. On a diagonal, keeps looking along either of its sides. */
export function faceAlong(facing: Facing, dx: number, dy: number): Facing {
  const { x, y } = AHEAD[facing];
  if (x * dx + y * dy > 0 || (!dx && !dy)) return facing;
  return dx ? (dx > 0 ? "E" : "W") : dy > 0 ? "S" : "N";
}

export const chebyshev = (a: Point, b: Point) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

export const samePoint = (a: Point, b: Point) => a.x === b.x && a.y === b.y;

export const inMap = (p: Point) => p.x >= 0 && p.y >= 0 && p.x < MAP_SIZE && p.y < MAP_SIZE;

export const rectInMap = (r: Rect) =>
  r.w > 0 && r.h > 0 && r.x >= 0 && r.y >= 0 && r.x + r.w <= MAP_SIZE && r.y + r.h <= MAP_SIZE;

export const rectContains = (r: Rect, p: Point) =>
  p.x >= r.x && p.y >= r.y && p.x < r.x + r.w && p.y < r.y + r.h;

export const rectsOverlap = (a: Rect, b: Rect) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export const clampToMap = (p: Point): Point => ({
  x: Math.min(MAP_SIZE - 1, Math.max(0, Math.round(p.x))),
  y: Math.min(MAP_SIZE - 1, Math.max(0, Math.round(p.y))),
});

/** Scale a coordinate written for the old, bigger map, keeping `size` tiles inside the map. */
const scaleLegacy = (v: number, size: number) =>
  Math.min(MAP_SIZE - size, Math.max(0, Math.floor((v * MAP_SIZE) / LEGACY_MAP_SIZE)));

/** A point from the old map, scaled into this one. Points already inside are kept. */
export const fitPoint = (p: Point): Point => (inMap(p) ? p : { x: scaleLegacy(p.x, 1), y: scaleLegacy(p.y, 1) });

/** A rect from the old map, scaled into this one (same size). Rects already inside are kept. */
export const fitRect = (r: Rect): Rect => {
  if (rectInMap(r)) return r;
  const w = Math.min(r.w, MAP_SIZE);
  const h = Math.min(r.h, MAP_SIZE);
  return { x: scaleLegacy(r.x, w), y: scaleLegacy(r.y, h), w, h };
};

/**
 * Nearest spot to `r` (same size, in rings of growing distance) that overlaps none of `taken`,
 * or null if there is none. Without `rng` the scan order is fixed, so every client picks the same
 * spot; with it, one of the free spots in the nearest ring is picked at random.
 */
export function nearestFreeRect(r: Rect, taken: Rect[], rng?: () => number): Rect | null {
  const fits = (c: Rect) => rectInMap(c) && !taken.some((t) => rectsOverlap(t, c));
  for (let d = 0; d < MAP_SIZE; d++) {
    const ring: Rect[] = [];
    for (let dy = -d; dy <= d; dy++) {
      // Inner rows only have the two edge tiles of the ring.
      for (let dx = -d; dx <= d; dx += Math.abs(dy) === d ? 1 : Math.max(1, 2 * d)) {
        const c = { ...r, x: r.x + dx, y: r.y + dy };
        if (!fits(c)) continue;
        if (!rng) return c;
        ring.push(c);
      }
    }
    if (ring.length > 0) return ring[Math.floor(rng!() * ring.length)]!;
  }
  return null;
}
