import { describe, expect, test } from "bun:test";
import { rectsOverlap, type Rect } from "../src/map/geometry";
import { areaText, compareTs, parseArea, Store } from "../src/state/store";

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
    expect(a("UA1")).toMatchObject({ rect: { x: 95, y: 95, w: 5, h: 5 }, unsaved: true }); // 100,100 is taken
    expect(a("UC1")?.rect).toEqual({ x: 100, y: 100, w: 5, h: 5 }); // current areas win the spot
    expect(a("UA1")!.rect).not.toEqual(a("UC1")!.rect);
    expect(a("UE1")).toMatchObject({ temp: true, unsaved: true, rect: { x: 180, y: 20 } });
    for (const x of s.areas) for (const y of s.areas) if (x !== y) expect(rectsOverlap(x.rect, y.rect)).toBe(false);
    expect(s.positions.get("UA1")).toMatchObject({ pos: { x: 100, y: 100 }, target: { x: 198, y: 198 }, moved: true });

    // Rewriting a moved area where it is shown keeps it there.
    const shown = a("UB1")!.rect;
    s.upsert(msg("2.1", "UB1", `AREA:UB1 ${shown.x},${shown.y},5,5`));
    expect(a("UB1")).toMatchObject({ rect: shown });
  });
});

test("the newest tileset counts for everyone, whoever posted it", () => {
  const s = new Store();
  s.load([msg("2.1", "UB1", "TILESET FNEW"), msg("1.1", "UA1", "TILESET FOLD")]);
  expect(s.tileset).toBe("FNEW");
  s.upsert(msg("3.1", "UA1", "TILESET default"));
  expect(s.tileset).toBeNull();
});

test("a canvas is replaced only by one that names it", () => {
  const s = new Store();
  const [a, b, c] = ["F00A", "F00B", "F00C"].map((f) => `CANVAS ${f} aaa9AAaaaaa aaa9BAaaaaa`);
  s.load([msg("3.1", "UC1", `${c} REPLACES F00A`), msg("1.1", "UA1", a!), msg("2.1", "UB1", b!)]);
  expect([s.canvas?.file, s.canvasAuthor]).toEqual(["F00C", "UC1"]);
  s.upsert(msg("4.1", "UB1", `${b} REPLACES F00A`)); // too late
  expect(s.canvas?.file).toBe("F00C");
});

describe("areas in the canvas", () => {
  test("lines survive being written and read; broken ones don't count", () => {
    const rect = { x: 91, y: 104, w: 14, h: 10 };
    expect(parseArea(areaText("C0AAA", rect))).toEqual({ key: "C0AAA", rect });
    expect(parseArea(areaText("C0AAA", null))).toEqual({ key: "C0AAA", rect: null });
    for (const t of ["AREA C0AAA", "AREA C0AAA 1 2 3", "AREA UA1 1 1 9 9", "AREA C0AAA 198 1 5 5", "AREA:C0AAA 1,1,5,5"]) expect(parseArea(t)).toBeNull();
  });

  test("they win over old messages, also when deleted", () => {
    const s = new Store();
    s.load([msg("1.1", "UA1", "AREA:UA1 0,0,5,5"), msg("1.2", "UA1", "AREA:C0AAA 20,20,10,10"), msg("1.3", "UB1", "AREA:UB1 50,50,5,5"), msg("1.4", "UA1", "MAP1,1")]);
    s.setAreas(new Map([["UA1", { x: 30, y: 30, w: 5, h: 5 }], ["C0AAA", null]]));
    expect(s.areas).toEqual([
      { key: "UA1", kind: "user", rect: { x: 30, y: 30, w: 5, h: 5 } },
      { key: "UB1", kind: "user", rect: { x: 50, y: 50, w: 5, h: 5 }, unsaved: true, temp: true }, // no MAP yet
    ]);
  });

  test("overlapping ones are shifted the same way for everyone", () => {
    const list: [string, Rect][] = [["UB1", { x: 12, y: 10, w: 5, h: 5 }], ["UA1", { x: 10, y: 10, w: 5, h: 5 }]];
    const [a, b] = [list, [...list].reverse()].map((l) => {
      const s = new Store();
      s.setAreas(new Map(l));
      return s.areas;
    });
    expect(a).toEqual(b!);
    expect(a![0]!.rect.x).toBe(10);
    expect(a![1]!.unsaved).toBe(true);
    expect(rectsOverlap(a![0]!.rect, a![1]!.rect)).toBe(false);
  });

  test("people who never ran the map go along with their area", () => {
    const s = new Store();
    s.load([msg("1.1", "UA1", "TMPMAP:UB1 12,12"), msg("1.2", "UA1", "MAP12,12")]);
    s.setAreas(new Map([["UA1", { x: 60, y: 60, w: 5, h: 5 }], ["UB1", { x: 40, y: 40, w: 5, h: 5 }]]));
    expect(s.positions.get("UB1")?.pos).toEqual({ x: 42, y: 42 });
    expect(s.positions.get("UA1")?.pos).toEqual({ x: 12, y: 12 });
  });
});
