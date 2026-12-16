import { describe, expect, test } from "bun:test";
import { cellsOf, furnish, Layout, objects } from "../src/map/layout";
import { findPath } from "../src/map/pathfind";
import { encode, Message } from "../src/slack/protobuf";

const TABLE = [...objects.values()].find((o) => o.name === "table_2x2")!.id;
const STOOL = [...objects.values()].find((o) => o.name === "stool_red")!.id;

describe("Layout", () => {
  test("rows survive being saved and loaded", () => {
    const a = new Layout();
    a.set([{ x: 0, y: 7, layer: "ground", value: 101 }, { x: 199, y: 7, layer: "ground", value: 3843 }]);
    const text = a.row("ground", 7);
    expect(text).toHaveLength(404);
    expect(text).toMatch(/^F007[0-9A-Za-z]+$/);
    const b = new Layout();
    b.load([text, "Virtual Space map", "F999" + "0".repeat(400)]);
    expect(b.ground).toEqual(a.ground);
  });

  test("walls and furniture block, seats don't", () => {
    const l = new Layout();
    l.set([
      { x: 1, y: 1, layer: "ground", value: 101 },
      { x: 5, y: 6, layer: "objects", value: TABLE },
      { x: 9, y: 9, layer: "objects", value: STOOL },
    ]);
    const free = (x: number, y: number) => !l.blocked({ x, y });
    expect([free(1, 1), free(5, 6), free(6, 5), free(7, 6), free(5, 7), free(9, 9)]).toEqual([false, false, false, true, true, true]);
    expect(l.blocked(l.nearestFree({ x: 5, y: 6 }))).toBe(false);
  });

  test("an object replaces the ones under it and stays on the map", () => {
    const l = new Layout();
    l.set(l.place(TABLE, { x: 1, y: 2 })!);
    l.set(l.place(STOOL, { x: 2, y: 1 })!);
    expect(l.get("objects", { x: 1, y: 2 })).toBe(0);
    expect(l.place(TABLE, { x: 199, y: 4 })).toBeNull();
  });

  test("a room takes its tiles along", () => {
    const l = new Layout();
    const from = { x: 10, y: 10, w: 10, h: 10 };
    l.set(furnish(from, () => 0));
    const before = cellsOf(from).map((p) => [l.get("ground", p), l.get("objects", p)]);
    const to = { x: 13, y: 12, w: 10, h: 10 }; // overlaps where it was
    l.set(l.moveRoom(from, to));
    expect(cellsOf(to).map((p) => [l.get("ground", p), l.get("objects", p)])).toEqual(before);
    expect(l.isEmpty({ x: 10, y: 10, w: 10, h: 2 })).toBe(true);
    l.set(l.moveRoom(to, null));
    expect(l.isEmpty({ x: 0, y: 0, w: 60, h: 60 })).toBe(true);
  });
});

describe("furnish", () => {
  test("any design at any size stays inside and can be walked through", () => {
    for (let d = 0; d < 5; d++) {
      for (const [w, h] of [[3, 3], [5, 5], [6, 4], [7, 8], [12, 9], [50, 50]] as const) {
        const l = new Layout();
        const r = { x: 60, y: 60, w, h };
        l.set(furnish(r, () => d / 5));
        for (const p of cellsOf({ x: 50, y: 50, w: 80, h: 80 })) {
          const inside = p.x >= r.x && p.x < r.x + w && p.y >= r.y && p.y < r.y + h;
          if (!inside) expect(l.blocked(p)).toBe(false);
        }
        const center = { x: r.x + Math.floor(w / 2), y: r.y + Math.floor(h / 2) };
        expect(findPath({ x: 50, y: 70 }, l.nearestFree(center), l.blocked)).not.toBeNull();
        if (w === 5) expect(l.blocked({ x: r.x + 2, y: r.y + 2 })).toBe(false); // people start here
      }
    }
  });
});

test("protobuf round trip", () => {
  const m = new Message(new Uint8Array(encode([[1, "olá"], [2, 1797429151966], [12, [[1, [[1, "x".repeat(300)]]]]], [7, "a"], [7, "b"]])));
  expect(m.string(1)).toBe("olá");
  expect(m.number(2)).toBe(1797429151966);
  expect(m.message(12)?.message(1)?.string(1)).toHaveLength(300);
  expect(m.number(3)).toBe(0);
});
