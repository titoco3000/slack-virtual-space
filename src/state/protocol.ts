import type { Point, Rect } from "../map/geometry";

/**
 * Shared state lives in one Slack channel as one-line messages:
 *
 *   MAP<x>,<y>                     position
 *   MAP<x>,<y>><tx>,<ty>           position + walk target (older clients; read only)
 *   ...@<C|D|G id>                 suffix: in that map huddle
 *   ...@busy                       suffix: in a huddle started outside the map
 *   AREA:<U|C id> <x>,<y>,<w>,<h>  personal area (U) or channel area (C)
 *   AREA:<C id> deleted            channel area removed
 *   TMPMAP:<U id> <x>,<y>          position of a user who hasn't run the map yet
 *   TMPAREA:<U id> <x>,<y>,5,5     their temporary personal area
 *
 * TMP messages are written by other map users for online people without a MAP: anyone can edit
 * them (newest wins), and the user's own MAP/AREA always replace them.
 * The huddle suffix exists because huddles in DMs are invisible to everyone outside the DM.
 */
export type HuddleTag = { channel: string } | "busy";

export type StateMessage =
  | { kind: "map"; pos: Point; target?: Point; huddle?: HuddleTag }
  | { kind: "area"; key: string; rect: Rect | null }
  | { kind: "tmpmap"; user: string; pos: Point }
  | { kind: "tmparea"; user: string; rect: Rect };

const INT = "(\\d{1,4})";
const MAP_RE = new RegExp(`^MAP${INT},${INT}(?:>${INT},${INT})?(?:@(busy|[CDG][A-Z0-9]{2,}))?$`);
const AREA_RE = new RegExp(`^AREA:([UCGW][A-Z0-9]{2,}) (?:${INT},${INT},${INT},${INT}|(deleted))$`);
const TMPMAP_RE = new RegExp(`^TMPMAP:([UW][A-Z0-9]{2,}) ${INT},${INT}$`);
const TMPAREA_RE = new RegExp(`^TMPAREA:([UW][A-Z0-9]{2,}) ${INT},${INT},${INT},${INT}$`);

/** Slack escapes &, < and > in message text. */
const unescape = (t: string) => t.replace(/&gt;/g, ">").replace(/&lt;/g, "<").replace(/&amp;/g, "&");

export function parse(text: string): StateMessage | null {
  const t = unescape(text).trim();
  let m = MAP_RE.exec(t);
  if (m) {
    const msg: StateMessage = { kind: "map", pos: { x: +m[1]!, y: +m[2]! } };
    if (m[3] !== undefined) msg.target = { x: +m[3], y: +m[4]! };
    if (m[5]) msg.huddle = m[5] === "busy" ? "busy" : { channel: m[5] };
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
  return null;
}

export function serialize(msg: StateMessage): string {
  switch (msg.kind) {
    case "map": {
      let out = `MAP${msg.pos.x},${msg.pos.y}`;
      if (msg.target) out += `>${msg.target.x},${msg.target.y}`;
      if (msg.huddle) out += `@${msg.huddle === "busy" ? "busy" : msg.huddle.channel}`;
      return out;
    }
    case "area":
      return msg.rect
        ? `AREA:${msg.key} ${msg.rect.x},${msg.rect.y},${msg.rect.w},${msg.rect.h}`
        : `AREA:${msg.key} deleted`;
    case "tmpmap":
      return `TMPMAP:${msg.user} ${msg.pos.x},${msg.pos.y}`;
    case "tmparea":
      return `TMPAREA:${msg.user} ${msg.rect.x},${msg.rect.y},${msg.rect.w},${msg.rect.h}`;
  }
}

/** Personal area keys are user IDs, channel area keys are channel IDs. */
export const isUserKey = (key: string) => key.startsWith("U") || key.startsWith("W");
