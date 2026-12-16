import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import tiles from "../src/map/tiles.json";

/** Checks a tileset folder against docs/tileset.md. TILESET=<dir> checks another one. */
const dir = process.env.TILESET ?? new URL("../static/tileset", import.meta.url).pathname;

function pictures(kind: string) {
  return new Map(
    readdirSync(`${dir}/${kind}`).map((file) => {
      const png = readFileSync(`${dir}/${kind}/${file}`);
      expect(png.toString("latin1", 1, 4)).toBe("PNG");
      return [Number.parseInt(file, 10), { file, w: png.readUInt32BE(16), h: png.readUInt32BE(20) }] as const;
    }),
  );
}

describe("tileset", () => {
  test("tile numbers are unique and fit in two characters", () => {
    for (const list of [[...tiles.floors, ...tiles.walls], tiles.objects]) {
      const ids = list.map((t) => t.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(Math.max(...ids)).toBeLessThan(62 * 62);
    }
  });

  test("has every tile", () => {
    for (const kind of ["floors", "walls", "objects"] as const) {
      expect([...pictures(kind).keys()].sort((a, b) => a - b)).toEqual(tiles[kind].map((t) => t.id));
    }
  });

  test("pictures have the right size", () => {
    for (const [id, p] of pictures("floors")) expect([p.file, p.h, p.w === 16 || (p.w === 752 && id !== 0)]).toEqual([p.file, 16, true]);
    for (const p of pictures("walls").values()) expect([p.file, p.h, p.w === 16 || p.w === 32]).toEqual([p.file, 32, true]);
    for (const p of pictures("objects").values()) expect([p.file, p.w % 2]).toEqual([p.file, 0]);
  });

  test("avatars are 4x4 sheets numbered from 0", () => {
    const sheets = pictures("avatars");
    expect([...sheets.keys()].sort((a, b) => a - b)).toEqual([...Array(sheets.size).keys()]);
    for (const p of sheets.values()) expect([p.file, p.w === p.h, p.w % 4]).toEqual([p.file, true, 0]);
  });
});
