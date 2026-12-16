/** The floors of the whole map in one picture, for the 2D and the 3D pixelated views. */
import { floors, raised, rugs, walls, type Layout } from "../map/layout";
import { MAP_SIZE } from "../shared/constants";
import { T } from "./camera";
import type { Tileset } from "./tileset";

/** How far indoor floors are raised, in pixels. */
const STEP = 4;
export const SHADOW = "rgba(12,16,40,.3)";

/** What a floor's neighbors add up to, see "Floor edges" in docs/tileset.md. */
const NEIGHBORS: [number, number, number][] = [
  [0, -1, 1], [1, -1, 2], [1, 0, 4], [1, 1, 8], [0, 1, 16], [-1, 1, 32], [-1, 0, 64], [-1, -1, 128],
];
/** Corners only count when both sides next to them are set. */
function normalMask(m: number): number {
  for (const [corner, sides] of [[2, 1 | 4], [8, 16 | 4], [32, 16 | 64], [128, 1 | 64]] as const) if ((m & sides) !== sides) m &= ~corner;
  return m;
}
const MASKS = [...new Set(Array.from({ length: 256 }, (_, m) => normalMask(m)))].sort((a, b) => a - b);

export class GroundPicture {
  readonly canvas = document.createElement("canvas");
  private drawn: Uint16Array | null = null;
  private drawnVersion = -1;
  private drawnSet: Tileset | null = null;

  /** Indoor floors end in a step down to the grass, which is in its shadow. Not those with edges of their own. */
  private drawStep(ctx: CanvasRenderingContext2D, set: Tileset, x: number, y: number, at: (x: number, y: number) => number) {
    const step = (v: number) => raised.has(v) && set.floors.get(v)?.width === T;
    const px = x * T;
    const py = y * T;
    if (at(x, y) !== 0) {
      if (!step(at(x, y))) return;
      ctx.fillStyle = "rgba(255,255,255,.35)";
      if (at(x - 1, y) === 0) ctx.fillRect(px, py, 1, T);
      if (at(x, y + 1) === 0) ctx.fillRect(px, py + T - 1, T, 1);
      ctx.fillStyle = "rgba(0,0,0,.35)";
      if (at(x + 1, y) === 0) ctx.fillRect(px + T - 1, py, 1, T);
      return;
    }
    if (step(at(x, y - 1))) {
      ctx.fillStyle = "#4a3b3a";
      ctx.fillRect(px, py, T, STEP);
      ctx.fillStyle = "#2e2527";
      ctx.fillRect(px, py + STEP - 1, T, 1);
      ctx.fillStyle = SHADOW;
      ctx.fillRect(px, py + STEP, T, 3);
    }
    if (step(at(x - 1, y))) {
      ctx.fillStyle = SHADOW;
      ctx.fillRect(px, py, 4, T);
    }
  }

  /** Draws again only the rows near a change. Returns those rows, null for all of them. */
  update(layout: Layout, set: Tileset): number[] | null {
    const all = !this.drawn || this.drawnSet !== set;
    if (!all && this.drawnVersion === layout.version) return [];
    if (all) this.canvas.width = this.canvas.height = MAP_SIZE * T;
    const ctx = this.canvas.getContext("2d", { willReadFrequently: true })!;
    const dirty = new Set<number>();
    for (let y = 0; y < MAP_SIZE; y++) {
      let changed = all;
      for (let i = y * MAP_SIZE; !changed && i < (y + 1) * MAP_SIZE; i++) changed = layout.ground[i] !== this.drawn![i];
      // Edges look at the neighbors.
      if (changed) for (let d = -1; d <= 1; d++) dirty.add(y + d);
    }
    const at = (x: number, y: number) => layout.get("ground", { x, y });
    for (const y of dirty) {
      if (y < 0 || y >= MAP_SIZE) continue;
      for (let x = 0; x < MAP_SIZE; x++) {
        const grass = set.floors.get(0);
        if (grass) ctx.drawImage(grass, x * T, y * T);
        const here = at(x, y);
        if (here === 0) {
          this.drawStep(ctx, set, x, y, at);
          continue;
        }
        if (floors.has(here)) {
          const around = NEIGHBORS.map(([dx, dy]) => at(x + dx, y + dy));
          const draw = (id: number, joins: (v: number) => boolean) => {
            const image = set.floors.get(id);
            if (!image) return;
            let mask = 0;
            NEIGHBORS.forEach(([, , bit], i) => (mask |= joins(around[i]!) ? bit : 0));
            const picture = image.width === T ? 0 : MASKS.indexOf(normalMask(mask));
            ctx.drawImage(image, picture * T, 0, T, T, x * T, y * T, T, T);
          };
          if (rugs.has(here)) {
            // The floor next to a rug goes on under its edge.
            const under = around.find((v) => v !== 0 && v !== here && floors.has(v));
            if (under !== undefined) draw(under, (v) => v !== 0);
            draw(here, (v) => v === here || walls.has(v));
          } else {
            // Edges are only for where the grass begins. Two floors meet in a straight line.
            draw(here, (v) => v !== 0);
          }
        }
        this.drawStep(ctx, set, x, y, at);
      }
    }
    this.drawn = layout.ground.slice();
    this.drawnVersion = layout.version;
    this.drawnSet = set;
    return all ? null : [...dirty].filter((y) => y >= 0 && y < MAP_SIZE);
  }
}
