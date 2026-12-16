import { STEPS_PER_SECOND } from "../shared/constants";
import { chebyshev, faceAlong, samePoint, type Facing, type Point } from "./geometry";
import { walkPath, type Blocked } from "./pathfind";

/** Farther than this, remote avatars jump instead of walking. */
const SNAP_DISTANCE = 60;
/** How long a key is held before walking in a new direction. A shorter press only turns. */
const TURN_MS = 120;
/** Steps this close together are one walk. */
const SAME_WALK_MS = 60;
const STEP_MS = 1000 / STEPS_PER_SECOND;

/**
 * One avatar's movement: a tile position, where it looks, a queue of tiles to walk, and a sub-tile offset for
 * smooth drawing. Time is passed in, so this is deterministic and testable.
 */
export class Motion {
  tile: Point;
  path: Point[] = [];
  facing: Facing;
  private stepStart = 0;
  private turnedAt = -Infinity;
  /** Where to look at the end of the walk, if not where the last step went. */
  private arrival: Facing | undefined;

  constructor(start: Point, facing: Facing = "S") {
    this.tile = { ...start };
    this.facing = facing;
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

  /** Where it will look at the end of the walk. */
  get finalFacing(): Facing {
    let { facing, tile } = this;
    for (const next of this.path) {
      facing = faceAlong(facing, next.x - tile.x, next.y - tile.y);
      tile = next;
    }
    return facing;
  }

  /** Look where the step in progress goes. */
  private faceStep() {
    const next = this.path[0];
    if (next) this.facing = faceAlong(this.facing, next.x - this.tile.x, next.y - this.tile.y);
  }

  /** Look there once arrived, or now if standing still. */
  faceOnArrival(facing: Facing | undefined) {
    this.arrival = facing;
    if (facing && !this.moving) this.facing = facing;
  }

  /**
   * Turns to where a key press leads. Returns whether to wait before stepping: from a standstill,
   * a short press only turns. While walking it turns without a pause.
   */
  turn(dx: number, dy: number, now: number): boolean {
    const facing = faceAlong(this.facing, dx, dy);
    if (facing !== this.facing) {
      this.facing = facing;
      this.turnedAt = now - this.stepStart > SAME_WALK_MS ? now : -Infinity;
    }
    return now - this.turnedAt < TURN_MS;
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
    this.faceStep();
  }

  /** Queue a single step (keyboard). Only call when not moving. */
  step(next: Point, now: number) {
    if (this.moving || samePoint(next, this.tile)) return;
    // Right after another step, go on from when that one ended, for an even pace.
    if (now - this.stepStart > SAME_WALK_MS) this.stepStart = now;
    this.path = [next];
    this.faceStep();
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
      this.faceStep();
      changed = true;
    }
    if (changed && !this.moving && this.arrival) this.facing = this.arrival;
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
