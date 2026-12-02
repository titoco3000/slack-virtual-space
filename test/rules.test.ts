import { describe, expect, test } from "bun:test";
import { evaluate, hostOf, proximityGroup, quietSpot, type ActiveHuddle, type RulesInput } from "../src/huddle/rules";
import type { Area } from "../src/state/store";

const areas: Area[] = [
  { key: "UA", kind: "user", rect: { x: 100, y: 100, w: 5, h: 5 }, ts: "1.0", author: "UA" },
  { key: "C0CHAN", kind: "channel", rect: { x: 200, y: 200, w: 10, h: 10 }, ts: "1.0", author: "UA" },
];

const huddles = (...hs: ActiveHuddle[]) => new Map(hs.map((h) => [h.channel, h]));

function input(me: string, pos: Record<string, [number, number]>, extra: Partial<RulesInput> = {}): RulesInput {
  return {
    me,
    positions: new Map(Object.entries(pos).map(([u, [x, y]]) => [u, { x, y }])),
    areas,
    huddles: new Map(),
    busy: new Set(),
    current: null,
    prevGroup: new Set(),
    ...extra,
  };
}

describe("proximity", () => {
  test("distance below 3 groups, transitively", () => {
    const g = proximityGroup(
      "UA",
      new Map([
        ["UA", { x: 0, y: 0 }],
        ["UB", { x: 2, y: 2 }],
        ["UC", { x: 4, y: 0 }],
        ["UD", { x: 10, y: 10 }],
      ]),
      [],
    );
    expect([...g].sort()).toEqual(["UA", "UB", "UC"]);
  });

  test("3 tiles is too far, but an existing group holds up to 4", () => {
    const pos = new Map([
      ["UA", { x: 0, y: 0 }],
      ["UB", { x: 3, y: 0 }],
    ]);
    expect(proximityGroup("UA", pos, []).size).toBe(1);
    expect(proximityGroup("UA", pos, [], new Set(["UA", "UB"])).size).toBe(2);
    pos.set("UB", { x: 5, y: 0 });
    expect(proximityGroup("UA", pos, [], new Set(["UA", "UB"])).size).toBe(1);
  });

  test("users inside areas don't group", () => {
    const pos = new Map([
      ["UA", { x: 99, y: 100 }],
      ["UB", { x: 100, y: 100 }],
    ]);
    expect(proximityGroup("UA", pos, areas).size).toBe(1);
  });
});

describe("evaluate: proximity", () => {
  const pair = { UA: [0, 0], UB: [1, 1] } as Record<string, [number, number]>;

  test("lowest ID starts a DM huddle with the next one; the other waits", () => {
    expect(evaluate(input("UA", pair)).action).toEqual({ type: "start-dm", with: "UB" });
    expect(evaluate(input("UB", pair)).action).toEqual({ type: "none" });
  });

  test("the DM partner joins once the huddle is announced", () => {
    const h = huddles({ channel: "D0AB", participants: ["UA"] });
    expect(evaluate(input("UB", pair, { huddles: h })).action).toEqual({ type: "join", channel: "D0AB" });
  });

  test("newcomer joins (knocks) the zone huddle; members stay; host is the lowest ID", () => {
    const pos = { ...pair, UC: [2, 2] } as Record<string, [number, number]>;
    const h = huddles({ channel: "D0AB", participants: ["UB", "UA"] });
    const inside = { huddles: h, current: { channel: "D0AB", managed: true } };
    const host = evaluate(input("UA", pos, inside));
    expect(host.action).toEqual({ type: "none" });
    expect([...host.users].sort()).toEqual(["UA", "UB", "UC"]);
    expect(hostOf(h.get("D0AB")!.participants)).toBe("UA");
    expect(evaluate(input("UC", pos, { huddles: h })).action).toEqual({ type: "join", channel: "D0AB" });
  });

  test("merging groups go to the bigger huddle", () => {
    const pos = { UA: [0, 0], UB: [1, 0], UC: [3, 0], UD: [4, 0], UE: [5, 0] } as Record<string, [number, number]>;
    const h = huddles({ channel: "D0AB", participants: ["UA", "UB"] }, { channel: "G0CDE", participants: ["UC", "UD", "UE"] });
    const r = evaluate(input("UA", pos, { huddles: h, current: { channel: "D0AB", managed: true } }));
    expect(r.action).toEqual({ type: "join", channel: "G0CDE" });
  });

  test("a huddle with someone outside the zone is not ours", () => {
    const h = huddles({ channel: "D0BX", participants: ["UB", "UX"] });
    // UB is in an unrelated huddle; UA neither joins it nor rings UB.
    expect(evaluate(input("UA", pair, { huddles: h })).action).toEqual({ type: "none" });
  });

  test("busy users are never rung", () => {
    expect(evaluate(input("UA", pair, { busy: new Set(["UB"]) })).action).toEqual({ type: "none" });
  });

  test("walking away leaves a managed huddle only", () => {
    expect(evaluate(input("UA", { UA: [0, 0] }, { current: { channel: "D0AB", managed: true } })).action).toEqual({ type: "leave" });
    expect(evaluate(input("UA", { UA: [0, 0] }, { current: { channel: "D0DM", managed: false } })).action).toEqual({ type: "none" });
  });

  test("staying alone in my huddle keeps it", () => {
    const h = huddles({ channel: "D0AB", participants: ["UA"] });
    const r = evaluate(input("UA", { UA: [0, 0], UC: [1, 0] }, { huddles: h, current: { channel: "D0AB", managed: true } }));
    expect(r.action).toEqual({ type: "none" });
    expect(evaluate(input("UC", { UA: [0, 0], UC: [1, 0] }, { huddles: h })).action).toEqual({ type: "join", channel: "D0AB" });
  });
});

describe("evaluate: people without the extension", () => {
  const passive = new Set(["UA"]);

  test("a map user rings them, even when their ID is lower", () => {
    expect(evaluate(input("UB", { UA: [100, 100], UB: [102, 102] }, { passive })).action).toEqual({
      type: "start-dm",
      with: "UA",
    });
  });

  test("the lowest map user rings the lowest other member; others join after", () => {
    const pos = { UA: [100, 100], UB: [101, 101], UC: [102, 102] } as Record<string, [number, number]>;
    expect(evaluate(input("UB", pos, { passive })).action).toEqual({ type: "start-dm", with: "UA" });
    expect(evaluate(input("UC", pos, { passive })).action).toEqual({ type: "none" });
  });

  test("they never host, and don't start channel huddles", () => {
    expect(hostOf(["UA", "UC", "UB"], passive)).toBe("UB");
    expect(evaluate(input("UB", { UA: [201, 201], UB: [205, 205] }, { passive })).action).toEqual({ type: "none" });
  });
});

describe("evaluate: areas", () => {
  test("personal area: second person triggers a DM huddle", () => {
    const pos = { UA: [100, 100], UB: [102, 102] } as Record<string, [number, number]>;
    expect(evaluate(input("UA", pos)).action).toEqual({ type: "start-dm", with: "UB" });
    expect(evaluate(input("UB", pos)).action).toEqual({ type: "none" });
  });

  test("alone in an area does nothing", () => {
    expect(evaluate(input("UA", { UA: [100, 100] })).action).toEqual({ type: "none" });
    expect(evaluate(input("UA", { UA: [205, 205] })).action).toEqual({ type: "none" });
  });

  test("channel area uses the channel's huddle", () => {
    expect(evaluate(input("UB", { UA: [201, 201], UB: [205, 205] })).action).toEqual({ type: "join", channel: "C0CHAN" });
    const h = huddles({ channel: "C0CHAN", participants: ["UX"] });
    expect(evaluate(input("UB", { UB: [205, 205] }, { huddles: h })).action).toEqual({ type: "join", channel: "C0CHAN" });
    expect(evaluate(input("UB", { UA: [201, 201], UB: [205, 205] }, { locked: new Set(["C0CHAN"]) })).action).toEqual({
      type: "none",
    });
  });
});

describe("hanging up", () => {
  const desk = areas[0]!; // UA's desk at 100,100 5x5

  test("goes to my desk when nobody else is there", () => {
    expect(quietSpot(desk, { x: 0, y: 0 }, [{ x: 50, y: 50 }], areas)).toEqual({ x: 102, y: 102 });
  });

  test("else to the nearest spot outside areas and away from everyone", () => {
    const others = [{ x: 101, y: 101 }, { x: 99, y: 103 }];
    const p = quietSpot(desk, { x: 0, y: 0 }, others, areas);
    expect(areas.some((a) => p.x >= a.rect.x && p.y >= a.rect.y && p.x < a.rect.x + a.rect.w && p.y < a.rect.y + a.rect.h)).toBe(false);
    for (const o of others) expect(Math.max(Math.abs(o.x - p.x), Math.abs(o.y - p.y))).toBeGreaterThan(4);
    expect(Math.max(Math.abs(p.x - 102), Math.abs(p.y - 102))).toBeLessThanOrEqual(8);
  });
});
