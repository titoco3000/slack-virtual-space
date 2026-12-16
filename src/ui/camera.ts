/** Where tiles are on the screen: seen straight from above, or tilted as in DS-era Pokémon games. */
import type { Point } from "../map/geometry";

/** World units per tile on the tilted map. x goes right, y up, z towards the viewer. */
export const T = 16;
const PITCH = (59.0515 * Math.PI) / 180;
export const SIN = Math.sin(PITCH);
export const COS = Math.cos(PITCH);
/** Distance to the ground, for a view this many units high. */
const DISTANCE = 666.922;
const VIEW_HEIGHT = 260;

export interface Camera {
  /** Screen position of a point, in tiles, `height` units above the ground. */
  project(p: Point, height?: number): Point;
  /** The reverse: the point in tiles at that height. */
  unproject(s: Point, height?: number): Point;
}

/** `center` is the tile at the middle of the `w`×`h` screen, `s` the size of a tile there. */
export function flatCamera(center: Point, s: number, w: number, h: number): Camera {
  return {
    project: (p) => ({ x: (p.x - center.x) * s + w / 2, y: (p.y - center.y) * s + h / 2 }),
    unproject: (p) => ({ x: center.x + (p.x - w / 2) / s, y: center.y + (p.y - h / 2) / s }),
  };
}

export class TiltedCamera implements Camera {
  /** Pixels per unit at the center. */
  readonly zoom: number;
  readonly distance: number;

  constructor(
    readonly center: Point,
    s: number,
    readonly w: number,
    readonly h: number,
  ) {
    this.zoom = s / T;
    // Farther away for larger views, so the perspective always looks the same.
    this.distance = DISTANCE * Math.max(1, h / this.zoom / VIEW_HEIGHT);
  }

  project(p: Point, height = 0): Point {
    const z = (p.y - this.center.y) * T;
    const k = (this.zoom * this.distance) / (this.distance - z * COS - height * SIN);
    return { x: this.w / 2 + (p.x - this.center.x) * T * k, y: this.h / 2 - (height * COS - z * SIN) * k };
  }

  unproject(s: Point, height = 0): Point {
    const d = this.distance;
    const up = (this.h / 2 - s.y) / this.zoom;
    const z = (up * (d - height * SIN) - height * COS * d) / (up * COS - SIN * d);
    const x = ((s.x - this.w / 2) / this.zoom) * ((d - z * COS - height * SIN) / d);
    return { x: this.center.x + x / T, y: this.center.y + z / T };
  }

  /** For WebGL. World units, with the origin at the corner of the map. */
  matrix(): { matrix: Float32Array; near: number; far: number; z: number } {
    const d = this.distance;
    const near = d * 0.2;
    const far = d * 3;
    const x = this.center.x * T;
    const z = this.center.y * T;
    const sx = (2 * this.zoom * d) / this.w;
    const sy = (2 * this.zoom * d) / this.h;
    const a = -(far + near) / (far - near);
    const b = (-2 * far * near) / (far - near);
    const tz = -COS * z - d;
    const matrix = new Float32Array([
      sx, 0, 0, 0,
      0, sy * COS, a * SIN, -SIN,
      0, -sy * SIN, a * COS, -COS,
      -sx * x, sy * SIN * z, a * tz + b, -tz,
    ]);
    return { matrix, near, far, z: z + d * COS };
  }
}
