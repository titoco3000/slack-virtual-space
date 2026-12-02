import { describe, expect, test } from "bun:test";
import { chebyshev, fitPoint, fitRect, nearestFreeRect, rectsOverlap } from "../src/map/geometry";
import { MAP_SIZE } from "../src/shared/constants";
import { findPath, straightLine } from "../src/map/pathfind";
import { centerFreeArea } from "../src/map/placement";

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
    const a = findPath({ x: 10, y: 10 }, { x: 150, y: 190 });
    const b = findPath({ x: 10, y: 10 }, { x: 150, y: 190 });
    expect(a).toEqual(b);
  });

  test("unreachable and out of bounds", () => {
    const box = (q: { x: number; y: number }) => chebyshev(q, { x: 50, y: 50 }) === 2;
    expect(findPath({ x: 50, y: 50 }, { x: 0, y: 0 }, box)).toBeNull();
    expect(findPath({ x: 0, y: 0 }, { x: MAP_SIZE, y: 0 })).toBeNull();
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
  const center = Math.floor((MAP_SIZE - 5) / 2);

  test("empty map: the center", () => {
    expect(centerFreeArea([], () => 0.5)).toEqual({ x: center, y: center, w: 5, h: 5 });
  });

  test("taken center: a free spot in the nearest ring", () => {
    const taken = [{ x: center, y: center, w: 5, h: 5 }];
    for (const v of [0, 0.3, 0.99]) {
      const r = centerFreeArea(taken, () => v)!;
      expect(rectsOverlap(r, taken[0]!)).toBe(false);
      expect(chebyshev(r, { x: center, y: center })).toBe(5);
    }
  });

  test("finds the last hole on a full map", () => {
    const taken = [
      { x: 0, y: 0, w: 200, h: 100 },
      { x: 0, y: 105, w: 200, h: 95 },
      { x: 0, y: 100, w: 140, h: 5 },
      { x: 145, y: 100, w: 55, h: 5 },
    ];
    expect(centerFreeArea(taken, () => 0.5)).toEqual({ x: 140, y: 100, w: 5, h: 5 });
    expect(centerFreeArea([{ x: 0, y: 0, w: MAP_SIZE, h: MAP_SIZE }])).toBeNull();
  });
});

describe("old map coordinates", () => {
  test("scaled into the map, keeping size; in-map ones untouched", () => {
    const inside = { x: 10, y: 10, w: 5, h: 5 };
    expect(fitRect(inside)).toBe(inside);
    expect(fitRect({ x: 500, y: 600, w: 5, h: 5 })).toEqual({ x: 100, y: 120, w: 5, h: 5 });
    expect(fitRect({ x: 990, y: 990, w: 10, h: 10 })).toEqual({ x: 190, y: 190, w: 10, h: 10 });
    expect(fitPoint({ x: 999, y: 5 })).toEqual({ x: 199, y: 1 });
  });

  test("nearest free spot", () => {
    const r = { x: 10, y: 10, w: 5, h: 5 };
    expect(nearestFreeRect(r, [])).toEqual(r);
    const moved = nearestFreeRect(r, [{ x: 10, y: 10, w: 5, h: 5 }])!;
    expect(rectsOverlap(moved, { x: 10, y: 10, w: 5, h: 5 })).toBe(false);
    expect(chebyshev(moved, r)).toBe(5);
    expect(nearestFreeRect({ x: 0, y: 0, w: 5, h: 5 }, [{ x: 0, y: 0, w: MAP_SIZE, h: MAP_SIZE }])).toBeNull();
  });
});
