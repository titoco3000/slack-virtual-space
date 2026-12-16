import { expect, test } from "bun:test";
import { Motion } from "../src/map/motion";
import { flatCamera, TiltedCamera } from "../src/ui/camera";

test("both cameras find the tile under a screen position", () => {
  for (const cam of [flatCamera({ x: 100, y: 100 }, 32, 1200, 800), new TiltedCamera({ x: 100, y: 100 }, 32, 1200, 800)]) {
    expect(cam.project({ x: 100, y: 100 })).toEqual({ x: 600, y: 400 });
    for (const p of [{ x: 90, y: 92 }, { x: 113, y: 108 }]) {
      for (const height of [0, 48]) {
        const q = cam.unproject(cam.project(p, height), height);
        expect(q.x).toBeCloseTo(p.x);
        expect(q.y).toBeCloseTo(p.y);
      }
    }
  }
});

test("walking never jumps, also when the goal changes halfway through a step", () => {
  const m = new Motion({ x: 0, y: 0 });
  m.walkTo({ x: 6, y: 0 }, 1000);
  let last = m.draw(1000);
  for (let now = 1010; now < 4000; now += 10) {
    if (now === 1200) m.walkTo({ x: 0, y: 5 }, now);
    const p = m.draw(now);
    expect(Math.max(Math.abs(p.x - last.x), Math.abs(p.y - last.y))).toBeLessThan(0.1);
    last = p;
  }
  expect(last).toEqual({ x: 0, y: 5 });
});
