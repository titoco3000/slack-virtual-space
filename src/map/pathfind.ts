import { MAP_SIZE } from "../shared/constants";
import { inMap, samePoint, type Point } from "./geometry";

export type Blocked = (p: Point) => boolean;

export const noObstacles: Blocked = () => false;

/** Fixed neighbor order keeps paths identical on every client (others replay our walks). */
const DIRS: readonly [number, number][] = [
  [1, 0], [-1, 0], [0, 1], [0, -1],
  [1, 1], [1, -1], [-1, 1], [-1, -1],
];
const DIAG = Math.SQRT2;

const octile = (a: Point, b: Point) => {
  const dx = Math.abs(a.x - b.x);
  const dy = Math.abs(a.y - b.y);
  return Math.max(dx, dy) + (DIAG - 1) * Math.min(dx, dy);
};

/** Min-heap on [f, h, seq], so ties break the same way everywhere. */
class Heap {
  private items: { node: number; f: number; h: number; seq: number }[] = [];
  get size() {
    return this.items.length;
  }
  private less(i: number, j: number) {
    const a = this.items[i]!;
    const b = this.items[j]!;
    return a.f !== b.f ? a.f < b.f : a.h !== b.h ? a.h < b.h : a.seq < b.seq;
  }
  private swap(i: number, j: number) {
    const t = this.items[i]!;
    this.items[i] = this.items[j]!;
    this.items[j] = t;
  }
  push(item: { node: number; f: number; h: number; seq: number }) {
    this.items.push(item);
    let i = this.items.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.less(i, p)) break;
      this.swap(i, p);
      i = p;
    }
  }
  pop() {
    const top = this.items[0]!;
    const last = this.items.pop()!;
    if (this.items.length > 0) {
      this.items[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < this.items.length && this.less(l, m)) m = l;
        if (r < this.items.length && this.less(r, m)) m = r;
        if (m === i) break;
        this.swap(i, m);
        i = m;
      }
    }
    return top;
  }
}

const idx = (p: Point) => p.y * MAP_SIZE + p.x;
const pt = (n: number): Point => ({ x: n % MAP_SIZE, y: Math.floor(n / MAP_SIZE) });

/**
 * A* on the tile grid, 8 directions, no corner cutting past blocked tiles.
 * Returns the tiles to walk (start excluded, goal included), or null if unreachable or the
 * search exceeds `maxNodes`.
 */
export function findPath(start: Point, goal: Point, blocked: Blocked = noObstacles, maxNodes = 200_000): Point[] | null {
  if (!inMap(start) || !inMap(goal) || blocked(goal)) return null;
  if (samePoint(start, goal)) return [];

  const g = new Map<number, number>();
  const parent = new Map<number, number>();
  const closed = new Set<number>();
  const open = new Heap();
  let seq = 0;

  const s = idx(start);
  const goalIdx = idx(goal);
  g.set(s, 0);
  const h0 = octile(start, goal);
  open.push({ node: s, f: h0, h: h0, seq: seq++ });

  while (open.size > 0) {
    const { node } = open.pop();
    if (node === goalIdx) {
      const path: Point[] = [];
      for (let n = node; n !== s; n = parent.get(n)!) path.push(pt(n));
      return path.reverse();
    }
    if (closed.has(node)) continue;
    closed.add(node);
    if (closed.size > maxNodes) return null;

    const cur = pt(node);
    const gCur = g.get(node)!;
    for (const [dx, dy] of DIRS) {
      const next = { x: cur.x + dx, y: cur.y + dy };
      if (!inMap(next) || blocked(next)) continue;
      if (dx !== 0 && dy !== 0 && (blocked({ x: cur.x + dx, y: cur.y }) || blocked({ x: cur.x, y: cur.y + dy }))) continue;
      const n = idx(next);
      if (closed.has(n)) continue;
      const cost = gCur + (dx !== 0 && dy !== 0 ? DIAG : 1);
      if (cost >= (g.get(n) ?? Infinity)) continue;
      g.set(n, cost);
      parent.set(n, node);
      const h = octile(next, goal);
      open.push({ node: n, f: cost + h, h, seq: seq++ });
    }
  }
  return null;
}

/** Straight line walk, used when A* gives up. Ignores obstacles. */
export function straightLine(start: Point, goal: Point): Point[] {
  const path: Point[] = [];
  let { x, y } = start;
  while (x !== goal.x || y !== goal.y) {
    x += Math.sign(goal.x - x);
    y += Math.sign(goal.y - y);
    path.push({ x, y });
  }
  return path;
}

export function walkPath(start: Point, goal: Point, blocked: Blocked = noObstacles): Point[] {
  return findPath(start, goal, blocked) ?? straightLine(start, goal);
}
