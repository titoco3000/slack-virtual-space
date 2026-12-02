import { describe, expect, test } from "bun:test";
import { grid, nearestSlot } from "../src/ui/huddle-bar";

describe("meeting gallery", () => {
  test("up to three tiles go side by side or stacked, more make a grid", () => {
    expect(grid(2, [16 / 9], 1600, 500)).toEqual([2, 1]); // wide area: side by side
    expect(grid(2, [16 / 9, 4 / 3], 600, 1000)).toEqual([1, 2]); // tall area: stacked
    expect(grid(3, [], 600, 1000)).toEqual([1, 3]); // no video yet: assume 16:9
    expect(grid(3, [9 / 16, 9 / 16, 9 / 16], 600, 1000)).toEqual([3, 1]); // portrait cameras side by side
    expect(grid(1, [], 600, 1000)).toEqual([1, 1]);
    expect(grid(5, [], 1600, 500)).toEqual([3, 2]);
  });

  test("a dropped card snaps to the nearest of eight spots", () => {
    expect(nearestSlot(10, 10, 900, 600)).toBe("tl");
    expect(nearestSlot(450, 590, 900, 600)).toBe("bc");
    expect(nearestSlot(440, 300, 900, 600)).toBe("ml"); // the centre goes left or right
    expect(nearestSlot(890, 300, 900, 600)).toBe("mr");
  });
});
