import { describe, expect, test } from "bun:test";
import { HuddleTracker } from "../src/huddle/tracker";
import { Motion } from "../src/map/motion";

describe("Motion", () => {
  test("walks one tile per step at 8 tiles/s", () => {
    const m = new Motion({ x: 0, y: 0 });
    m.walkTo({ x: 4, y: 0 }, 0, Infinity);
    m.update(124);
    expect(m.tile).toEqual({ x: 0, y: 0 });
    m.update(125);
    expect(m.tile).toEqual({ x: 1, y: 0 });
    expect(m.draw(187.5).x).toBeCloseTo(1.5);
    m.update(500);
    expect(m.tile).toEqual({ x: 4, y: 0 });
    expect(m.moving).toBe(false);
  });

  test("diagonal steps take longer, for the same speed", () => {
    const m = new Motion({ x: 0, y: 0 });
    m.walkTo({ x: 2, y: 2 }, 0, Infinity);
    m.update(176);
    expect(m.tile).toEqual({ x: 0, y: 0 });
    m.update(177);
    expect(m.tile).toEqual({ x: 1, y: 1 });
    m.step({ x: 9, y: 9 }, 180); // ignored, still walking
    m.update(354);
    expect(m.tile).toEqual({ x: 2, y: 2 });
  });

  test("far remote updates jump", () => {
    const m = new Motion({ x: 0, y: 0 });
    m.walkTo({ x: 500, y: 500 }, 0);
    expect(m.tile).toEqual({ x: 500, y: 500 });
  });

  test("step is ignored while moving", () => {
    const m = new Motion({ x: 0, y: 0 });
    m.step({ x: 1, y: 0 }, 0);
    m.step({ x: 2, y: 0 }, 10);
    expect(m.path).toEqual([{ x: 1, y: 0 }]);
  });

  test("a key press turns first, and steps only if held", () => {
    const m = new Motion({ x: 0, y: 0 });
    expect(m.turn(0, 1, 1000)).toBe(false); // already looks south
    expect(m.turn(1, 0, 1000)).toBe(true);
    expect(m.facing).toBe("E");
    expect(m.tile).toEqual({ x: 0, y: 0 });
    expect(m.turn(1, 0, 1100)).toBe(true);
    expect(m.turn(1, 0, 1120)).toBe(false);
    // Changing direction in the middle of a walk doesn't pause.
    m.step({ x: 1, y: 0 }, 1120);
    m.update(1250);
    expect(m.turn(0, -1, 1250)).toBe(false);
    expect(m.facing).toBe("N");
    // Diagonals keep looking along one of their sides.
    expect(m.turn(1, -1, 1250)).toBe(false);
    expect(m.facing).toBe("N");
  });

  test("looks where it walks, then where it was told to on arrival", () => {
    const m = new Motion({ x: 0, y: 0 }, "N");
    m.walkTo({ x: 2, y: 0 }, 0);
    m.faceOnArrival("W");
    expect(m.facing).toBe("E");
    expect(m.finalFacing).toBe("E");
    m.update(1000);
    expect(m.facing).toBe("W");
    m.faceOnArrival(undefined); // someone on an older version
    expect(m.facing).toBe("W");
  });
});

describe("HuddleTracker", () => {
  test("follows sh_room events", () => {
    const t = new HuddleTracker();
    t.load([{ call_id: "R1", channel_id: "C1", active_members: [] }]);
    expect(t.active().size).toBe(0);
    t.handle({ type: "sh_room_join", room: { id: "R1", channels: ["C1"], participants: ["UA"] } });
    expect(t.huddleOf("UA")).toBe("C1");
    t.handle({ type: "sh_room_leave", room: { id: "R1", channels: ["C1"], participants: [] } });
    expect(t.huddleOf("UA")).toBeUndefined();
    t.handle({ type: "sh_room_update", room: { id: "R1", channels: ["C1"], has_ended: true } });
    expect(t.huddles.size).toBe(0);
  });
});
