import { CHANNEL_AREA_MAX, CHANNEL_AREA_MIN, LEGACY_MAP_SIZE, PERSONAL_AREA_SIZE } from "../shared/constants";
import { fitPoint, fitRect, nearestFreeRect, rectInMap, rectsOverlap, type Point, type Rect } from "../map/geometry";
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
  ts: string;
  author: string;
  /** From a TMPAREA: anyone can move it until the owner places their own. */
  temp?: boolean;
  /** Written for the old, bigger map and placed into this one; the message still says otherwise. */
  moved?: boolean;
}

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

type Version = { ts: string; author: string; rect: Rect | null; temp?: boolean };

/**
 * Resolve area messages into the current set of areas.
 *
 * For each key the newest message is the intended state. Keys are processed in order of their
 * newest message (oldest first); each key takes its newest version that is valid and does not
 * overlap an already accepted area. So the area that got somewhere first keeps the spot, and a
 * rejected edit falls back to the previous version of that area.
 */
export function resolveAreas(messages: Parsed[]): Area[] {
  const byKey = new Map<string, Version[]>();
  const temps = new Map<string, Version[]>();
  for (const { raw, msg } of messages) {
    if (msg.kind === "tmparea") {
      const list = temps.get(msg.user) ?? [];
      list.push({ ts: raw.ts, author: raw.user, rect: msg.rect, temp: true });
      temps.set(msg.user, list);
      continue;
    }
    if (msg.kind !== "area") continue;
    // Only the owner can place a personal area.
    if (isUserKey(msg.key) && raw.user !== msg.key) continue;
    const list = byKey.get(msg.key) ?? [];
    list.push({ ts: raw.ts, author: raw.user, rect: msg.rect });
    byKey.set(msg.key, list);
  }
  // A temporary area counts only while its owner has no area of their own.
  for (const [user, list] of temps) if (!byKey.has(user)) byKey.set(user, list);
  const keys = [...byKey.entries()].map(([key, versions]) => {
    versions.sort((a, b) => compareTs(b.ts, a.ts));
    return { key, versions };
  });
  keys.sort((a, b) => compareTs(a.versions[0]!.ts, b.versions[0]!.ts) || (a.key < b.key ? -1 : 1));

  // Pass 1 takes areas written for this map. A key whose versions reach one written for the old,
  // bigger map waits for pass 2, which scales those in and shifts them to the nearest free spot.
  // So legacy areas fill in around current ones, and rewriting one where it was shown keeps it.
  const accepted: Area[] = [];
  const legacy: { key: string; kind: Area["kind"]; versions: Version[] }[] = [];
  const take = (key: string, kind: Area["kind"], v: Version, rect: Rect, moved: boolean): boolean => {
    if (!validAreaRect(kind, rect) || accepted.some((a) => rectsOverlap(a.rect, rect))) return false;
    accepted.push({ key, kind, rect, ts: v.ts, author: v.author, ...(v.temp ? { temp: true } : {}), ...(moved ? { moved: true } : {}) });
    return true;
  };
  for (const { key, versions } of keys) {
    const kind = isUserKey(key) ? "user" : "channel";
    for (const [i, v] of versions.entries()) {
      if (v.rect === null) break; // deleted; older versions don't come back
      if (isLegacyRect(v.rect)) {
        legacy.push({ key, kind, versions: versions.slice(i) });
        break;
      }
      if (take(key, kind, v, v.rect, false)) break;
    }
  }
  for (const { key, kind, versions } of legacy) {
    for (const v of versions) {
      if (v.rect === null) break;
      if (!isLegacyRect(v.rect)) {
        if (take(key, kind, v, v.rect, false)) break;
        continue;
      }
      const rect = nearestFreeRect(fitRect(v.rect), accepted.map((a) => a.rect));
      if (rect && take(key, kind, v, rect, true)) break;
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

  positions = new Map<string, Position>();
  areas: Area[] = [];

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

  /** All messages of one kind written by a user, newest first. */
  ownMessages(user: string, kind: StateMessage["kind"]): Parsed[] {
    return [...this.messages.values()]
      .filter((p) => p.raw.user === user && p.msg.kind === kind)
      .sort((a, b) => compareTs(b.raw.ts, a.raw.ts));
  }

  /** The user's personal area message ts, if any. */
  personalAreaTs(user: string): string | undefined {
    return this.ownMessages(user, "area").find((p) => p.msg.kind === "area" && p.msg.key === user)?.raw.ts;
  }

  /** Older AREA messages by this user for this key, safe to delete. */
  supersededAreaTs(user: string, key: string): string[] {
    const own = this.ownMessages(user, "area").filter((p) => p.msg.kind === "area" && p.msg.key === key);
    return own.slice(1).map((p) => p.raw.ts);
  }

  /** Older TMPMAP/TMPAREA messages by `author` about `user`, safe to delete. */
  supersededTempTs(author: string, user: string): string[] {
    const out: string[] = [];
    for (const kind of ["tmpmap", "tmparea"] as const) {
      const own = this.ownMessages(author, kind).filter((p) => "user" in p.msg && p.msg.user === user);
      out.push(...own.slice(1).map((p) => p.raw.ts));
    }
    return out;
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
      positions.set(raw.user, { user: raw.user, ts: raw.ts, huddle: msg.huddle, ...fitPosition(msg.pos, msg.target) });
    }
    // Temporary positions, newest wins, only for users with no MAP of their own.
    for (const { raw, msg } of all) {
      if (msg.kind !== "tmpmap") continue;
      const prev = positions.get(msg.user);
      if (prev && (!prev.temp || compareTs(prev.ts, raw.ts) > 0)) continue;
      positions.set(msg.user, { user: msg.user, ts: raw.ts, temp: true, ...fitPosition(msg.pos) });
    }
    this.positions = positions;

    this.areas = resolveAreas(all);

    for (const fn of this.listeners) fn();
  }
}
