import { describe, expect, test } from "bun:test";
import { compareTs, Store } from "../src/state/store";

const msg = (ts: string, user: string, text: string) => ({ ts, user, text });

describe("compareTs", () => {
  test("orders numerically", () => {
    expect(compareTs("1796149209.682469", "1796149209.682470")).toBeLessThan(0);
    expect(compareTs("999999999.9", "1000000000.1")).toBeLessThan(0);
    expect(compareTs("1.5", "1.500000")).toBe(0);
  });
});

describe("Store", () => {
  test("position follows edits of the same message", () => {
    const s = new Store();
    s.load([msg("100.1", "UA1", "MAP1,1"), msg("100.2", "UB1", "hello")]);
    expect(s.positions.get("UA1")?.pos).toEqual({ x: 1, y: 1 });
    s.upsert(msg("100.1", "UA1", "MAP5,6>9,9"));
    expect(s.positions.get("UA1")).toMatchObject({ pos: { x: 5, y: 6 }, target: { x: 9, y: 9 } });
    expect(s.positions.has("UB1")).toBe(false);
  });

  test("personal area must be placed by its owner and be 5x5", () => {
    const s = new Store();
    s.load([
      msg("1.1", "UA1", "AREA:UA1 0,0,5,5"),
      msg("1.2", "UB1", "AREA:UA1 50,50,5,5"),
      msg("1.3", "UB1", "AREA:UB1 10,10,6,6"),
    ]);
    expect(s.areas).toHaveLength(1);
    expect(s.areas[0]).toMatchObject({ key: "UA1", rect: { x: 0, y: 0 } });
  });

  test("first come keeps an overlapping spot", () => {
    const s = new Store();
    s.load([msg("1.1", "UA1", "AREA:UA1 0,0,5,5"), msg("1.2", "UB1", "AREA:UB1 2,2,5,5")]);
    expect(s.areas.map((a) => a.key)).toEqual(["UA1"]);
  });

  test("channel area: newest edit wins, rejected edit falls back, delete removes", () => {
    const s = new Store();
    s.load([
      msg("1.1", "UA1", "AREA:C0AAA 100,100,10,10"),
      msg("1.2", "UB1", "AREA:C0AAA 200,200,10,10"),
    ]);
    expect(s.areas[0]?.rect).toEqual({ x: 200, y: 200, w: 10, h: 10 });

    s.upsert(msg("1.3", "UB1", "AREA:UB1 300,300,5,5"));
    s.upsert(msg("1.4", "UA1", "AREA:C0AAA 298,298,10,10")); // overlaps UB1's area
    expect(s.areas.find((a) => a.key === "C0AAA")?.rect).toEqual({ x: 200, y: 200, w: 10, h: 10 });

    s.upsert(msg("1.5", "UA1", "AREA:C0AAA deleted"));
    expect(s.areas.find((a) => a.key === "C0AAA")).toBeUndefined();
  });

  test("oldest claim per channel wins; remove works", () => {
    const s = new Store();
    s.load([msg("2.2", "UB1", "HUDDLE:C0POOL group"), msg("2.1", "UA1", "HUDDLE:C0POOL area:UA1")]);
    expect(s.claims.get("C0POOL")).toMatchObject({ user: "UA1", zone: "area:UA1" });
    s.remove("2.1");
    expect(s.claims.get("C0POOL")).toMatchObject({ user: "UB1" });
  });

  test("superseded own area messages", () => {
    const s = new Store();
    s.load([msg("1.1", "UA1", "AREA:C0AAA 1,1,5,5"), msg("1.2", "UA1", "AREA:C0AAA 9,9,5,5")]);
    expect(s.supersededAreaTs("UA1", "C0AAA")).toEqual(["1.1"]);
  });
});
