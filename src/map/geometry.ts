import { MAP_SIZE } from "../shared/constants";

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const chebyshev = (a: Point, b: Point) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

export const samePoint = (a: Point, b: Point) => a.x === b.x && a.y === b.y;

export const inMap = (p: Point) => p.x >= 0 && p.y >= 0 && p.x < MAP_SIZE && p.y < MAP_SIZE;

export const rectInMap = (r: Rect) =>
  r.w > 0 && r.h > 0 && r.x >= 0 && r.y >= 0 && r.x + r.w <= MAP_SIZE && r.y + r.h <= MAP_SIZE;

export const rectContains = (r: Rect, p: Point) =>
  p.x >= r.x && p.y >= r.y && p.x < r.x + r.w && p.y < r.y + r.h;

export const rectsOverlap = (a: Rect, b: Rect) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export const clampToMap = (p: Point): Point => ({
  x: Math.min(MAP_SIZE - 1, Math.max(0, Math.round(p.x))),
  y: Math.min(MAP_SIZE - 1, Math.max(0, Math.round(p.y))),
});
