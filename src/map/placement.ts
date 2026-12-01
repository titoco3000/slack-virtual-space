import { MAP_SIZE, PERSONAL_AREA_SIZE } from "../shared/constants";
import { rectsOverlap, type Rect } from "./geometry";

/** Random free square of `size` tiles, or null if the map is full. */
export function randomFreeArea(taken: Rect[], rng: () => number = Math.random, size = PERSONAL_AREA_SIZE): Rect | null {
  const max = MAP_SIZE - size;
  const free = (r: Rect) => !taken.some((t) => rectsOverlap(t, r));
  for (let i = 0; i < 200; i++) {
    const r = { x: Math.floor(rng() * (max + 1)), y: Math.floor(rng() * (max + 1)), w: size, h: size };
    if (free(r)) return r;
  }
  // Crowded map: scan from a random row.
  const startY = Math.floor(rng() * (max + 1));
  for (let k = 0; k <= max; k++) {
    const y = (startY + k) % (max + 1);
    for (let x = 0; x <= max; x++) {
      const r = { x, y, w: size, h: size };
      if (free(r)) return r;
    }
  }
  return null;
}
