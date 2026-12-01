import { describe, expect, test } from "bun:test";
import { chebyshev, rectsOverlap } from "../src/map/geometry";
import { findPath, straightLine } from "../src/map/pathfind";
import { randomFreeArea } from "../src/map/placement";

describe("pathfind", () => {
  test("diagonal path on an open map", () => {
    const p = findPath({ x: 0, y: 0 }, { x: 5, y: 3 })!;
    expect(p).toHaveLength(5);
    expect(p.at(-1)).toEqual({ x: 5, y: 3 });
    let prev = { x: 0, y: 0 };
    for (const s of p) {
      expect(chebyshev(prev, s)).toBe(1);
      prev = s;
    }
  });

  test("walks around a wall", () => {
    const wall = (q: { x: number; y: number }) => q.x === 5 && q.y >= 0 && q.y <= 8;
    const p = findPath({ x: 0, y: 4 }, { x: 10, y: 4 }, wall)!;
    expect(p.some(wall)).toBe(false);
    expect(p.at(-1)).toEqual({ x: 10, y: 4 });
  });

  test("deterministic", () => {
    const a = findPath({ x: 10, y: 10 }, { x: 400, y: 900 });
    const b = findPath({ x: 10, y: 10 }, { x: 400, y: 900 });
    expect(a).toEqual(b);
  });

  test("unreachable and out of bounds", () => {
    const box = (q: { x: number; y: number }) => chebyshev(q, { x: 50, y: 50 }) === 2;
    expect(findPath({ x: 50, y: 50 }, { x: 0, y: 0 }, box)).toBeNull();
    expect(findPath({ x: 0, y: 0 }, { x: 1000, y: 0 })).toBeNull();
  });

  test("straight line", () => {
    expect(straightLine({ x: 0, y: 0 }, { x: 2, y: 3 })).toEqual([
      { x: 1, y: 1 },
      { x: 2, y: 2 },
      { x: 2, y: 3 },
    ]);
  });
});

describe("placement", () => {
  test("picks a free 5x5 spot", () => {
    const taken = [{ x: 0, y: 0, w: 500, h: 1000 }];
    let seed = 1;
    const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 20; i++) {
      const r = randomFreeArea(taken, rng)!;
      expect(r.w).toBe(5);
      expect(rectsOverlap(r, taken[0]!)).toBe(false);
      expect(r.x + r.w).toBeLessThanOrEqual(1000);
    }
  });

  test("finds the last hole on a full map", () => {
    const taken = [
      { x: 0, y: 0, w: 1000, h: 500 },
      { x: 0, y: 505, w: 1000, h: 495 },
      { x: 0, y: 500, w: 700, h: 5 },
      { x: 705, y: 500, w: 295, h: 5 },
    ];
    expect(randomFreeArea(taken, () => 0.5)).toEqual({ x: 700, y: 500, w: 5, h: 5 });
  });
});
