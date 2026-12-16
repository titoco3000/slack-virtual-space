import type { Facing, Point, Rect } from "../map/geometry";
import type { CanvasRef } from "../slack/canvas";

/**
 * Shared state lives in one Slack channel as one-line messages:
 *
 *   MAP<x>,<y>                     position
 *   MAP<x>,<y><N|S|E|W>            position + where the avatar looks
 *   MAP<x>,<y>><tx>,<ty>           position + walk target (older clients; read only)
 *   ...@<C|D|G id>                 suffix: in that map huddle
 *   ...@busy                       suffix: in a huddle started outside the map
 *   TMPMAP:<U id> <x>,<y>          position of a user who hasn't run the map yet
 *   CANVAS <file> <thread> <doc>   the canvas with the map's tiles (the oldest one counts)
 *   ... REPLACES <file>            suffix: used instead of that one, which was deleted
 *   TILESET <file|default>         zip with everyone's tileset (the newest one counts)
 *   AVATAR<n>                      picture on the pixelated map
 *
 * Areas are in the canvas (see areaText in store.ts). Older versions had them here; these are only read:
 *
 *   AREA:<U|C id> <x>,<y>,<w>,<h>  personal area (U) or channel area (C)
 *   AREA:<C id> deleted            channel area removed
 *   TMPAREA:<U id> <x>,<y>,5,5     area of a user who hasn't run the map yet
 *
 * TMPMAPs are written by other map users for online people without a MAP: anyone can edit them
 * (newest wins), and the user's own MAP always replaces them.
 * The huddle suffix exists because huddles in DMs are invisible to everyone outside the DM.
 */
export type HuddleTag = { channel: string } | "busy";

export type StateMessage =
  | { kind: "map"; pos: Point; facing?: Facing; target?: Point; huddle?: HuddleTag }
  | { kind: "area"; key: string; rect: Rect | null }
  | { kind: "tmpmap"; user: string; pos: Point }
  | { kind: "tmparea"; user: string; rect: Rect }
  | { kind: "canvas"; canvas: CanvasRef; replaces?: string }
  | { kind: "tileset"; file: string | null }
  | { kind: "avatar"; avatar: number };

/** The ones this version writes. */
export type WrittenMessage = Exclude<StateMessage, { kind: "area" | "tmparea" }>;

const INT = "(\\d{1,4})";
const MAP_RE = new RegExp(`^MAP${INT},${INT}([NSEW])?(?:>${INT},${INT})?(?:@(busy|[CDG][A-Z0-9]{2,}))?$`);
const AREA_RE = new RegExp(`^AREA:([UCGW][A-Z0-9]{2,}) (?:${INT},${INT},${INT},${INT}|(deleted))$`);
const TMPMAP_RE = new RegExp(`^TMPMAP:([UW][A-Z0-9]{2,}) ${INT},${INT}$`);
const TMPAREA_RE = new RegExp(`^TMPAREA:([UW][A-Z0-9]{2,}) ${INT},${INT},${INT},${INT}$`);
const CANVAS_RE = /^CANVAS (F[A-Z0-9]{2,}) ([A-Za-z0-9]{11}) ([A-Za-z0-9]{11})(?: REPLACES (F[A-Z0-9]{2,}))?$/;
const TILESET_RE = /^TILESET (?:(F[A-Z0-9]{2,})|default)$/;
const AVATAR_RE = /^AVATAR(\d{1,4})$/;

/** Slack escapes &, < and > in message text. */
const unescape = (t: string) => t.replace(/&gt;/g, ">").replace(/&lt;/g, "<").replace(/&amp;/g, "&");

export function parse(text: string): StateMessage | null {
  const t = unescape(text).trim();
  let m = MAP_RE.exec(t);
  if (m) {
    const msg: StateMessage = { kind: "map", pos: { x: +m[1]!, y: +m[2]! } };
    if (m[3]) msg.facing = m[3] as Facing;
    if (m[4] !== undefined) msg.target = { x: +m[4], y: +m[5]! };
    if (m[6]) msg.huddle = m[6] === "busy" ? "busy" : { channel: m[6] };
    return msg;
  }
  m = AREA_RE.exec(t);
  if (m) {
    if (m[6]) return { kind: "area", key: m[1]!, rect: null };
    return { kind: "area", key: m[1]!, rect: { x: +m[2]!, y: +m[3]!, w: +m[4]!, h: +m[5]! } };
  }
  m = TMPMAP_RE.exec(t);
  if (m) return { kind: "tmpmap", user: m[1]!, pos: { x: +m[2]!, y: +m[3]! } };
  m = TMPAREA_RE.exec(t);
  if (m) return { kind: "tmparea", user: m[1]!, rect: { x: +m[2]!, y: +m[3]!, w: +m[4]!, h: +m[5]! } };
  m = CANVAS_RE.exec(t);
  if (m) {
    const canvas = { file: m[1]!, thread: m[2]!, document: m[3]! };
    return m[4] ? { kind: "canvas", canvas, replaces: m[4] } : { kind: "canvas", canvas };
  }
  m = TILESET_RE.exec(t);
  if (m) return { kind: "tileset", file: m[1] ?? null };
  m = AVATAR_RE.exec(t);
  if (m) return { kind: "avatar", avatar: +m[1]! };
  return null;
}

export function serialize(msg: WrittenMessage): string {
  switch (msg.kind) {
    case "map": {
      let out = `MAP${msg.pos.x},${msg.pos.y}${msg.facing ?? ""}`;
      if (msg.target) out += `>${msg.target.x},${msg.target.y}`;
      if (msg.huddle) out += `@${msg.huddle === "busy" ? "busy" : msg.huddle.channel}`;
      return out;
    }
    case "tmpmap":
      return `TMPMAP:${msg.user} ${msg.pos.x},${msg.pos.y}`;
    case "canvas":
      return `CANVAS ${msg.canvas.file} ${msg.canvas.thread} ${msg.canvas.document}${msg.replaces ? ` REPLACES ${msg.replaces}` : ""}`;
    case "tileset":
      return `TILESET ${msg.file ?? "default"}`;
    case "avatar":
      return `AVATAR${msg.avatar}`;
  }
}

/** Personal area keys are user IDs, channel area keys are channel IDs. */
export const isUserKey = (key: string) => key.startsWith("U") || key.startsWith("W");
