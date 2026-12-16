import { CHANNEL_AREA_MAX, CHANNEL_AREA_MIN, LEGACY_MAP_SIZE, PERSONAL_AREA_SIZE } from "../shared/constants";
import { fitPoint, fitRect, nearestFreeRect, rectContains, rectInMap, rectsOverlap, type Facing, type Point, type Rect } from "../map/geometry";
import type { CanvasRef } from "../slack/canvas";
import { isUserKey, parse, type HuddleTag, type StateMessage } from "./protocol";

/** A raw message from the state channel. `ts` never changes on edit. */
export interface RawMessage {
  ts: string;
  user: string;
  text: string;
}

export interface Position {
  user: string;
  ts: string;
  pos: Point;
  facing?: Facing;
  target?: Point;
  huddle?: HuddleTag;
  /** From a TMPMAP: the user hasn't run the map yet. */
  temp?: boolean;
  /** Written for the old, bigger map and scaled into this one; the message still says otherwise. */
  moved?: boolean;
}

export interface Area {
  key: string;
  kind: "user" | "channel";
  rect: Rect;
  /** Its owner hasn't run the map yet, so anyone can move it. */
  temp?: boolean;
  /** The canvas doesn't have it like this: it comes from an old message or was shifted off another area. */
  unsaved?: boolean;
}

/** An area's line in the canvas. Deleted ones keep their line, as lines that go missing are put back. */
export const areaText = (key: string, r: Rect | null) => `AREA ${key} ${r ? `${r.x} ${r.y} ${r.w} ${r.h}` : "deleted"}`;

export function parseArea(line: string): { key: string; rect: Rect | null } | null {
  const m = /^AREA ([UCGW][A-Z0-9]{2,}) (?:(\d{1,3}) (\d{1,3}) (\d{1,3}) (\d{1,3})|deleted)$/.exec(line.trim());
  if (!m) return null;
  const key = m[1]!;
  if (m[2] === undefined) return { key, rect: null };
  const rect = { x: +m[2], y: +m[3]!, w: +m[4]!, h: +m[5]! };
  return validAreaRect(kindOf(key), rect) ? { key, rect } : null;
}

const kindOf = (key: string): Area["kind"] => (isUserKey(key) ? "user" : "channel");

/** Compare Slack timestamps ("1796149209.682469") numerically. */
export function compareTs(a: string, b: string): number {
  const [ai = "0", af = ""] = a.split(".");
  const [bi = "0", bf = ""] = b.split(".");
  if (ai.length !== bi.length) return ai.length - bi.length;
  if (ai !== bi) return ai < bi ? -1 : 1;
  const fa = af.padEnd(6, "0");
  const fb = bf.padEnd(6, "0");
  return fa === fb ? 0 : fa < fb ? -1 : 1;
}

interface Parsed {
  raw: RawMessage;
  msg: StateMessage;
}

/** Fits the old, bigger map but not this one. */
const isLegacyRect = (r: Rect) =>
  !rectInMap(r) && r.w > 0 && r.h > 0 && r.x >= 0 && r.y >= 0 && r.x + r.w <= LEGACY_MAP_SIZE && r.y + r.h <= LEGACY_MAP_SIZE;

export function validAreaRect(kind: Area["kind"], r: Rect): boolean {
  if (!rectInMap(r)) return false;
  if (kind === "user") return r.w === PERSONAL_AREA_SIZE && r.h === PERSONAL_AREA_SIZE;
  return r.w >= CHANNEL_AREA_MIN && r.h >= CHANNEL_AREA_MIN && r.w <= CHANNEL_AREA_MAX && r.h <= CHANNEL_AREA_MAX;
}

type Version = { ts: string; rect: Rect | null };

/**
 * The current set of areas: `saved`, from the canvas, and those that are only in messages of older
 * versions.
 *
 * Saved areas that overlap (two people placed one at once) are shifted to the nearest free spot,
 * the same one on every client.
 *
 * Messages: for each key the newest message is the intended state. Keys are processed in order of their
 * newest message (oldest first); each key takes its newest version that is valid and does not
 * overlap an already accepted area. So the area that got somewhere first keeps the spot, and a
 * rejected edit falls back to the previous version of that area.
 */
export function resolveAreas(messages: Parsed[], saved: ReadonlyMap<string, Rect | null> = new Map()): Area[] {
  const byKey = new Map<string, Version[]>();
  const temps = new Map<string, Version[]>();
  for (const { raw, msg } of messages) {
    if (msg.kind === "tmparea") {
      const list = temps.get(msg.user) ?? [];
      list.push({ ts: raw.ts, rect: msg.rect });
      temps.set(msg.user, list);
      continue;
    }
    if (msg.kind !== "area") continue;
    // Only the owner can place a personal area.
    if (isUserKey(msg.key) && raw.user !== msg.key) continue;
    const list = byKey.get(msg.key) ?? [];
    list.push({ ts: raw.ts, rect: msg.rect });
    byKey.set(msg.key, list);
  }
  // A temporary area counts only while its owner has no area of their own.
  for (const [user, list] of temps) if (!byKey.has(user)) byKey.set(user, list);
  const keys = [...byKey.entries()].filter(([key]) => !saved.has(key)).map(([key, versions]) => {
    versions.sort((a, b) => compareTs(b.ts, a.ts));
    return { key, versions };
  });
  keys.sort((a, b) => compareTs(a.versions[0]!.ts, b.versions[0]!.ts) || (a.key < b.key ? -1 : 1));

  // Pass 1 takes areas written for this map. A key whose versions reach one written for the old,
  // bigger map waits for pass 2, which scales those in and shifts them to the nearest free spot.
  // So legacy areas fill in around current ones, and rewriting one where it was shown keeps it.
  const accepted: Area[] = [];
  const overlapping: [string, Rect][] = [];
  for (const [key, rect] of [...saved].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (!rect) continue;
    if (accepted.some((a) => rectsOverlap(a.rect, rect))) overlapping.push([key, rect]);
    else accepted.push({ key, kind: kindOf(key), rect });
  }
  for (const [key, old] of overlapping) {
    const rect = nearestFreeRect(old, accepted.map((a) => a.rect));
    if (rect) accepted.push({ key, kind: kindOf(key), rect, unsaved: true });
  }
  const legacy: { key: string; kind: Area["kind"]; versions: Version[] }[] = [];
  const take = (key: string, kind: Area["kind"], rect: Rect): boolean => {
    if (!validAreaRect(kind, rect) || accepted.some((a) => rectsOverlap(a.rect, rect))) return false;
    accepted.push({ key, kind, rect, unsaved: true });
    return true;
  };
  for (const { key, versions } of keys) {
    const kind = kindOf(key);
    for (const [i, v] of versions.entries()) {
      if (v.rect === null) break; // deleted; older versions don't come back
      if (isLegacyRect(v.rect)) {
        legacy.push({ key, kind, versions: versions.slice(i) });
        break;
      }
      if (take(key, kind, v.rect)) break;
    }
  }
  for (const { key, kind, versions } of legacy) {
    for (const v of versions) {
      if (v.rect === null) break;
      if (!isLegacyRect(v.rect)) {
        if (take(key, kind, v.rect)) break;
        continue;
      }
      const rect = nearestFreeRect(fitRect(v.rect), accepted.map((a) => a.rect));
      if (rect && take(key, kind, rect)) break;
    }
  }
  return accepted;
}

/** Scale positions written for the old, bigger map into this one. */
function fitPosition(pos: Point, target?: Point): Pick<Position, "pos" | "target" | "moved"> {
  const p = fitPoint(pos);
  const t = target && fitPoint(target);
  const moved = p !== pos || t !== target;
  return { pos: p, ...(t ? { target: t } : {}), ...(moved ? { moved: true } : {}) };
}

export class Store {
  private messages = new Map<string, Parsed>();
  private listeners = new Set<() => void>();

  private savedAreas: ReadonlyMap<string, Rect | null> = new Map();

  positions = new Map<string, Position>();
  areas: Area[] = [];
  /** The canvas with the tiles. If two people created one at once, the first message wins. */
  canvas: CanvasRef | undefined;
  /** Who created it. */
  canvasAuthor: string | undefined;
  /** Slack file with the workspace's tileset, null for the default one. */
  tileset: string | null = null;
  /** Avatar each user picked. */
  avatars = new Map<string, number>();

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Add or replace (on edit) a message. Returns false if it is not a state message. */
  upsert(raw: RawMessage, notify = true): boolean {
    const msg = parse(raw.text);
    if (!msg) {
      if (this.messages.delete(raw.ts) && notify) this.recompute();
      return false;
    }
    this.messages.set(raw.ts, { raw, msg });
    if (notify) this.recompute();
    return true;
  }

  remove(ts: string): void {
    if (this.messages.delete(ts)) this.recompute();
  }

  load(raws: RawMessage[]): void {
    this.messages.clear();
    for (const r of raws) this.upsert(r, false);
    this.recompute();
  }

  /** The areas in the canvas, null for deleted ones. */
  setAreas(saved: ReadonlyMap<string, Rect | null>): void {
    const text = (m: typeof saved) => [...m].map(([k, r]) => areaText(k, r)).sort().join();
    if (text(saved) === text(this.savedAreas)) return;
    this.savedAreas = saved;
    this.recompute();
  }

  /** All messages of one kind written by a user, newest first. */
  ownMessages(user: string, kind: StateMessage["kind"]): Parsed[] {
    return [...this.messages.values()]
      .filter((p) => p.raw.user === user && p.msg.kind === kind)
      .sort((a, b) => compareTs(b.raw.ts, a.raw.ts));
  }

  /** Older TMPMAP messages by `author` about `user`, safe to delete. */
  supersededTempTs(author: string, user: string): string[] {
    const own = this.ownMessages(author, "tmpmap").filter((p) => "user" in p.msg && p.msg.user === user);
    return own.slice(1).map((p) => p.raw.ts);
  }

  areaAt(p: Point): Area | undefined {
    return this.areas.find(
      (a) => p.x >= a.rect.x && p.y >= a.rect.y && p.x < a.rect.x + a.rect.w && p.y < a.rect.y + a.rect.h,
    );
  }

  private recompute(): void {
    const all = [...this.messages.values()];

    const positions = new Map<string, Position>();
    for (const { raw, msg } of all) {
      if (msg.kind !== "map") continue;
      const prev = positions.get(raw.user);
      if (prev && compareTs(prev.ts, raw.ts) > 0) continue;
      positions.set(raw.user, { user: raw.user, ts: raw.ts, huddle: msg.huddle, facing: msg.facing, ...fitPosition(msg.pos, msg.target) });
    }
    // Temporary positions, newest wins, only for users with no MAP of their own.
    for (const { raw, msg } of all) {
      if (msg.kind !== "tmpmap") continue;
      const prev = positions.get(msg.user);
      if (prev && (!prev.temp || compareTs(prev.ts, raw.ts) > 0)) continue;
      positions.set(msg.user, { user: msg.user, ts: raw.ts, temp: true, ...fitPosition(msg.pos) });
    }
    this.positions = positions;

    const ranTheMap = (user: string) => positions.has(user) && !positions.get(user)!.temp;
    this.areas = resolveAreas(all, this.savedAreas).map((a) => (a.kind === "user" && !ranTheMap(a.key) ? { ...a, temp: true } : a));
    // People who haven't run the map are always in their area, also after it moved without a new TMPMAP.
    for (const a of this.areas) {
      const p = positions.get(a.key);
      if (p?.temp && !rectContains(a.rect, p.pos)) {
        positions.set(a.key, { ...p, pos: { x: a.rect.x + Math.floor(a.rect.w / 2), y: a.rect.y + Math.floor(a.rect.h / 2) }, moved: undefined });
      }
    }

    const byTime = all.sort((a, b) => compareTs(a.raw.ts, b.raw.ts));
    this.canvas = this.canvasAuthor = undefined;
    // The oldest canvas, then the oldest replacement of that one, and so on. A replacement is always
    // newer than what it replaces, so one pass in order of time is enough.
    for (const { raw, msg } of byTime) {
      if (msg.kind !== "canvas" || (this.canvas && msg.replaces !== this.canvas.file)) continue;
      this.canvas = msg.canvas;
      this.canvasAuthor = raw.user;
    }
    this.tileset = null;
    this.avatars = new Map();
    for (const { raw, msg } of byTime) {
      if (msg.kind === "avatar") this.avatars.set(raw.user, msg.avatar);
      else if (msg.kind === "tileset") this.tileset = msg.file;
    }

    for (const fn of this.listeners) fn();
  }
}
