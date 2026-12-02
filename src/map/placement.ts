import { MAP_SIZE, PERSONAL_AREA_SIZE } from "../shared/constants";
import { nearestFreeRect, type Rect } from "./geometry";

/**
 * Free square of `size` tiles as close as possible to the center of the map, or null if the map
 * is full. Ties are broken at random so two clients placing at once rarely pick the same spot.
 */
export function centerFreeArea(taken: Rect[], rng: () => number = Math.random, size = PERSONAL_AREA_SIZE): Rect | null {
  const c = Math.floor((MAP_SIZE - size) / 2);
  return nearestFreeRect({ x: c, y: c, w: size, h: size }, taken, rng);
}
