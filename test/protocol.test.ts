import { describe, expect, test } from "bun:test";
import { parse, serialize, type StateMessage } from "../src/state/protocol";

describe("protocol", () => {
  test("parses positions", () => {
    expect(parse("MAP12,412")).toEqual({ kind: "map", pos: { x: 12, y: 412 } });
    expect(parse("MAP1,2>30,40")).toEqual({ kind: "map", pos: { x: 1, y: 2 }, target: { x: 30, y: 40 } });
  });

  test("decodes Slack's HTML escaping", () => {
    expect(parse("MAP1,2&gt;30,40")).toEqual({ kind: "map", pos: { x: 1, y: 2 }, target: { x: 30, y: 40 } });
  });

  test("parses the huddle suffix", () => {
    expect(parse("MAP1,2@D07SLR76NF8")).toEqual({ kind: "map", pos: { x: 1, y: 2 }, huddle: { channel: "D07SLR76NF8" } });
    expect(parse("MAP1,2&gt;3,4@busy")).toEqual({ kind: "map", pos: { x: 1, y: 2 }, target: { x: 3, y: 4 }, huddle: "busy" });
  });

  test("parses areas", () => {
    expect(parse("AREA:U073UCS51V5 10,20,5,5")).toEqual({
      kind: "area",
      key: "U073UCS51V5",
      rect: { x: 10, y: 20, w: 5, h: 5 },
    });
    expect(parse("AREA:C0CNEVC1JAJ deleted")).toEqual({ kind: "area", key: "C0CNEVC1JAJ", rect: null });
  });

  test("ignores other text", () => {
    for (const t of ["hello", "MAP12", "MAP-1,2", "MAP1,2>3", "AREA:U1 1,2,3", "MAP1,2@nobody", "MAP12,412 extra"]) {
      expect(parse(t)).toBeNull();
    }
  });

  test("round-trips", () => {
    const msgs: StateMessage[] = [
      { kind: "map", pos: { x: 0, y: 999 } },
      { kind: "map", pos: { x: 5, y: 6 }, target: { x: 7, y: 8 } },
      { kind: "area", key: "C0123ABC", rect: { x: 1, y: 2, w: 10, h: 12 } },
      { kind: "area", key: "C0123ABC", rect: null },
      { kind: "map", pos: { x: 5, y: 6 }, huddle: { channel: "G0123ABC" } },
      { kind: "map", pos: { x: 5, y: 6 }, target: { x: 1, y: 1 }, huddle: "busy" },
    ];
    for (const m of msgs) expect(parse(serialize(m))).toEqual(m);
  });
});
