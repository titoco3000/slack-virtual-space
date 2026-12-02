import { describe, expect, test } from "bun:test";
import { rectsOverlap } from "../src/map/geometry";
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
      msg("1.1", "UA1", "AREA:C0AAA 20,20,10,10"),
      msg("1.2", "UB1", "AREA:C0AAA 40,40,10,10"),
    ]);
    expect(s.areas[0]?.rect).toEqual({ x: 40, y: 40, w: 10, h: 10 });

    s.upsert(msg("1.3", "UB1", "AREA:UB1 60,60,5,5"));
    s.upsert(msg("1.4", "UA1", "AREA:C0AAA 58,58,10,10")); // overlaps UB1's area
    expect(s.areas.find((a) => a.key === "C0AAA")?.rect).toEqual({ x: 40, y: 40, w: 10, h: 10 });

    s.upsert(msg("1.5", "UA1", "AREA:C0AAA deleted"));
    expect(s.areas.find((a) => a.key === "C0AAA")).toBeUndefined();
  });

  test("position carries the huddle tag", () => {
    const s = new Store();
    s.load([msg("1.1", "UA1", "MAP1,1@D0AB")]);
    expect(s.positions.get("UA1")?.huddle).toEqual({ channel: "D0AB" });
  });

  test("superseded own area messages", () => {
    const s = new Store();
    s.load([msg("1.1", "UA1", "AREA:C0AAA 1,1,5,5"), msg("1.2", "UA1", "AREA:C0AAA 9,9,5,5")]);
    expect(s.supersededAreaTs("UA1", "C0AAA")).toEqual(["1.1"]);
  });

  test("temporary position and area: anyone writes, newest wins, owner's own replace them", () => {
    const s = new Store();
    s.load([
      msg("1.1", "UA1", "TMPAREA:UC1 10,10,5,5"),
      msg("1.2", "UA1", "TMPMAP:UC1 12,12"),
      msg("1.3", "UB1", "TMPAREA:UC1 20,20,5,5"),
      msg("1.4", "UB1", "TMPMAP:UC1 22,22"),
    ]);
    expect(s.areas.find((a) => a.key === "UC1")).toMatchObject({ kind: "user", temp: true, rect: { x: 20, y: 20 } });
    expect(s.positions.get("UC1")).toMatchObject({ pos: { x: 22, y: 22 }, temp: true });
    expect(s.supersededTempTs("UA1", "UC1")).toEqual([]);

    s.upsert(msg("2.1", "UC1", "AREA:UC1 40,40,5,5"));
    s.upsert(msg("2.2", "UC1", "MAP41,41"));
    expect(s.areas.find((a) => a.key === "UC1")).toMatchObject({ rect: { x: 40, y: 40 } });
    expect(s.areas.find((a) => a.key === "UC1")?.temp).toBeUndefined();
    expect(s.positions.get("UC1")?.temp).toBeUndefined();
    s.upsert(msg("3.1", "UA1", "TMPMAP:UC1 1,1"));
    expect(s.positions.get("UC1")?.pos).toEqual({ x: 41, y: 41 });
  });

  test("old map areas and positions are scaled in and shifted off taken spots", () => {
    const s = new Store();
    s.load([
      msg("1.1", "UA1", "AREA:UA1 500,500,5,5"), // offline owner, never rewrites it
      msg("1.2", "UB1", "AREA:UB1 502,502,5,5"), // scales onto the same spot
      msg("1.3", "UC1", "AREA:UC1 100,100,5,5"), // fits the new map: kept
      msg("1.4", "UD1", "TMPAREA:UE1 900,100,5,5"),
      msg("1.5", "UA1", "MAP502,502>990,990"),
    ]);
    const a = (k: string) => s.areas.find((x) => x.key === k);
    expect(a("UA1")).toMatchObject({ rect: { x: 95, y: 95, w: 5, h: 5 }, moved: true }); // 100,100 is taken
    expect(a("UC1")?.rect).toEqual({ x: 100, y: 100, w: 5, h: 5 }); // current areas win the spot
    expect(a("UA1")!.rect).not.toEqual(a("UC1")!.rect);
    expect(a("UB1")?.moved).toBe(true);
    expect(a("UE1")).toMatchObject({ temp: true, moved: true, rect: { x: 180, y: 20 } });
    for (const x of s.areas) for (const y of s.areas) if (x !== y) expect(rectsOverlap(x.rect, y.rect)).toBe(false);
    expect(s.positions.get("UA1")).toMatchObject({ pos: { x: 100, y: 100 }, target: { x: 198, y: 198 }, moved: true });

    // Rewriting a moved area where it is shown keeps it there.
    const shown = a("UB1")!.rect;
    s.upsert(msg("2.1", "UB1", `AREA:UB1 ${shown.x},${shown.y},5,5`));
    expect(a("UB1")).toMatchObject({ rect: shown });
    expect(a("UB1")?.moved).toBeUndefined();
  });
});
