import { STEPS_PER_SECOND } from "../shared/constants";
import { chebyshev, samePoint, type Point } from "./geometry";
import { walkPath, type Blocked } from "./pathfind";

/** Farther than this, remote avatars jump instead of walking. */
const SNAP_DISTANCE = 60;
const STEP_MS = 1000 / STEPS_PER_SECOND;

/**
 * One avatar's movement: a tile position, a queue of tiles to walk, and a sub-tile offset for
 * smooth drawing. Time is passed in, so this is deterministic and testable.
 */
export class Motion {
  tile: Point;
  path: Point[] = [];
  private stepStart = 0;

  constructor(start: Point) {
    this.tile = { ...start };
  }

  get moving() {
    return this.path.length > 0;
  }

  /** Duration of the step in progress. A diagonal one is longer, so it takes longer. */
  private get stepMs() {
    const next = this.path[0];
    return next && next.x !== this.tile.x && next.y !== this.tile.y ? STEP_MS * Math.SQRT2 : STEP_MS;
  }

  get destination(): Point {
    return this.path.at(-1) ?? this.tile;
  }

  /** Jump without animation. */
  place(p: Point) {
    this.tile = { ...p };
    this.path = [];
  }

  /** Walk to `goal`. Remote avatars that are far behind jump (`snapBeyond`). */
  walkTo(goal: Point, now: number, snapBeyond = SNAP_DISTANCE, blocked?: Blocked) {
    if (chebyshev(this.tile, goal) > snapBeyond) return this.place(goal);
    if (samePoint(this.destination, goal)) return;
    const next = this.path[0];
    if (next) {
      // Finish the step in progress, or the avatar would jump.
      this.path = samePoint(next, goal) ? [next] : [next, ...walkPath(next, goal, blocked)];
      return;
    }
    this.path = walkPath(this.tile, goal, blocked);
    this.stepStart = now;
  }

  /** Queue a single step (keyboard). Only call when not moving. */
  step(next: Point, now: number) {
    if (this.moving || samePoint(next, this.tile)) return;
    // Right after another step, go on from when that one ended, for an even pace.
    if (now - this.stepStart > 60) this.stepStart = now;
    this.path = [next];
  }

  /** Stop after the step in progress. */
  stop() {
    this.path.length = Math.min(1, this.path.length);
  }

  /** Advance to `now`. Returns true if the tile changed. */
  update(now: number): boolean {
    let changed = false;
    while (this.path.length > 0 && now - this.stepStart >= this.stepMs) {
      this.stepStart += this.stepMs;
      this.tile = this.path.shift()!;
      changed = true;
    }
    return changed;
  }

  /** Position for drawing, between tiles. */
  draw(now: number): Point {
    this.update(now);
    const next = this.path[0];
    if (!next) return this.tile;
    const t = Math.min(1, Math.max(0, (now - this.stepStart) / this.stepMs));
    return { x: this.tile.x + (next.x - this.tile.x) * t, y: this.tile.y + (next.y - this.tile.y) * t };
  }
}
