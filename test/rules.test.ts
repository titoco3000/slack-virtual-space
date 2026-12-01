import { describe, expect, test } from "bun:test";
import { evaluate, proximityGroup, type RulesInput } from "../src/huddle/rules";
import type { Area } from "../src/state/store";

const NOW = 2_000_000_000;
const areas: Area[] = [
  { key: "UA", kind: "user", rect: { x: 100, y: 100, w: 5, h: 5 }, ts: "1.0", author: "UA" },
  { key: "C0CHAN", kind: "channel", rect: { x: 200, y: 200, w: 10, h: 10 }, ts: "1.0", author: "UA" },
];

function input(me: string, pos: Record<string, [number, number]>, extra: Partial<RulesInput> = {}): RulesInput {
  return {
    me,
    positions: new Map(Object.entries(pos).map(([u, [x, y]]) => [u, { x, y }])),
    areas,
    huddles: new Map(),
    claims: new Map(),
    pool: ["C0P1", "C0P2"],
    current: null,
    prevGroup: new Set(),
    nowS: NOW,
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

describe("evaluate", () => {
  test("lowest ID starts a group huddle in a free pool channel", () => {
    const r = evaluate(input("UA", { UA: [0, 0], UB: [1, 1] }));
    expect(r.zone).toBe("group");
    expect(r.action).toEqual({ type: "start", channel: "C0P1", claimZone: "group" });
    expect(evaluate(input("UB", { UA: [0, 0], UB: [1, 1] })).action).toEqual({ type: "none" });
  });

  test("others join the starter's claim, then its huddle", () => {
    const claims = new Map([["C0P1", { channel: "C0P1", zone: "group", ts: `${NOW - 5}.0`, user: "UA" }]]);
    expect(evaluate(input("UB", { UA: [0, 0], UB: [1, 1] }, { claims })).action).toEqual({ type: "join", channel: "C0P1" });

    const huddles = new Map([["C0P1", { channel: "C0P1", participants: ["UA", "UB"] }]]);
    const r = evaluate(input("UB", { UA: [0, 0], UB: [1, 1] }, { claims, huddles, current: { channel: "C0P1", managed: true } }));
    expect(r.action).toEqual({ type: "none" });
  });

  test("merging groups go to the bigger huddle", () => {
    const claims = new Map([
      ["C0P1", { channel: "C0P1", zone: "group", ts: `${NOW - 500}.0`, user: "UA" }],
      ["C0P2", { channel: "C0P2", zone: "group", ts: `${NOW - 500}.0`, user: "UC" }],
    ]);
    const huddles = new Map([
      ["C0P1", { channel: "C0P1", participants: ["UA", "UB"] }],
      ["C0P2", { channel: "C0P2", participants: ["UC", "UD", "UE"] }],
    ]);
    const pos = { UA: [0, 0], UB: [1, 0], UC: [3, 0], UD: [4, 0], UE: [5, 0] } as Record<string, [number, number]>;
    const r = evaluate(input("UA", pos, { claims, huddles, current: { channel: "C0P1", managed: true } }));
    expect(r.action).toEqual({ type: "join", channel: "C0P2" });
  });

  test("walking away leaves a managed huddle only", () => {
    expect(evaluate(input("UA", { UA: [0, 0] }, { current: { channel: "C0P1", managed: true } })).action).toEqual({ type: "leave" });
    expect(evaluate(input("UA", { UA: [0, 0] }, { current: { channel: "D0DM", managed: false } })).action).toEqual({ type: "none" });
  });

  test("personal area: second person starts, third joins", () => {
    const pos = { UA: [100, 100], UB: [102, 102] } as Record<string, [number, number]>;
    expect(evaluate(input("UA", pos)).action).toEqual({ type: "start", channel: "C0P1", claimZone: "area:UA" });
    const claims = new Map([["C0P1", { channel: "C0P1", zone: "area:UA", ts: `${NOW - 1}.0`, user: "UA" }]]);
    expect(evaluate(input("UC", { ...pos, UC: [104, 104] }, { claims })).action).toEqual({ type: "join", channel: "C0P1" });
  });

  test("alone in an area does nothing", () => {
    expect(evaluate(input("UA", { UA: [100, 100] })).action).toEqual({ type: "none" });
    expect(evaluate(input("UA", { UA: [205, 205] })).action).toEqual({ type: "none" });
  });

  test("channel area uses the channel's huddle", () => {
    expect(evaluate(input("UB", { UA: [201, 201], UB: [205, 205] })).action).toEqual({ type: "start", channel: "C0CHAN" });
    const huddles = new Map([["C0CHAN", { channel: "C0CHAN", participants: ["UX"] }]]);
    expect(evaluate(input("UB", { UB: [205, 205] }, { huddles })).action).toEqual({ type: "join", channel: "C0CHAN" });
    expect(evaluate(input("UB", { UA: [201, 201], UB: [205, 205] }, { locked: new Set(["C0CHAN"]) })).action).toEqual({ type: "none" });
  });

  test("stale claims are ignored and their channel reused", () => {
    const claims = new Map([["C0P1", { channel: "C0P1", zone: "group", ts: `${NOW - 600}.0`, user: "UZ" }]]);
    expect(evaluate(input("UA", { UA: [0, 0], UB: [1, 1] }, { claims })).action).toEqual({
      type: "start",
      channel: "C0P1",
      claimZone: "group",
    });
  });
});
