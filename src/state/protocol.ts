import type { Point, Rect } from "../map/geometry";

/**
 * Shared state lives in one Slack channel as one-line messages:
 *
 *   MAP<x>,<y>                     position
 *   MAP<x>,<y>><tx>,<ty>           position + walk target (others replay the path)
 *   AREA:<U|C id> <x>,<y>,<w>,<h>  personal area (U) or channel area (C)
 *   AREA:<C id> deleted            channel area removed
 *   HUDDLE:<pool C id> <zone>      pool channel claimed for a zone ("group" or "area:<U id>")
 */
export type StateMessage =
  | { kind: "map"; pos: Point; target?: Point }
  | { kind: "area"; key: string; rect: Rect | null }
  | { kind: "huddle"; channel: string; zone: string };

const INT = "(\\d{1,4})";
const MAP_RE = new RegExp(`^MAP${INT},${INT}(?:>${INT},${INT})?$`);
const AREA_RE = new RegExp(`^AREA:([UCGW][A-Z0-9]{2,}) (?:${INT},${INT},${INT},${INT}|(deleted))$`);
const HUDDLE_RE = /^HUDDLE:([CG][A-Z0-9]{2,}) (group|area:[UW][A-Z0-9]{2,})$/;

/** Slack escapes &, < and > in message text. */
const unescape = (t: string) => t.replace(/&gt;/g, ">").replace(/&lt;/g, "<").replace(/&amp;/g, "&");

export function parse(text: string): StateMessage | null {
  const t = unescape(text).trim();
  let m = MAP_RE.exec(t);
  if (m) {
    const msg: StateMessage = { kind: "map", pos: { x: +m[1]!, y: +m[2]! } };
    if (m[3] !== undefined) msg.target = { x: +m[3], y: +m[4]! };
    return msg;
  }
  m = AREA_RE.exec(t);
  if (m) {
    if (m[6]) return { kind: "area", key: m[1]!, rect: null };
    return { kind: "area", key: m[1]!, rect: { x: +m[2]!, y: +m[3]!, w: +m[4]!, h: +m[5]! } };
  }
  m = HUDDLE_RE.exec(t);
  if (m) return { kind: "huddle", channel: m[1]!, zone: m[2]! };
  return null;
}

export function serialize(msg: StateMessage): string {
  switch (msg.kind) {
    case "map": {
      const base = `MAP${msg.pos.x},${msg.pos.y}`;
      return msg.target ? `${base}>${msg.target.x},${msg.target.y}` : base;
    }
    case "area":
      return msg.rect
        ? `AREA:${msg.key} ${msg.rect.x},${msg.rect.y},${msg.rect.w},${msg.rect.h}`
        : `AREA:${msg.key} deleted`;
    case "huddle":
      return `HUDDLE:${msg.channel} ${msg.zone}`;
  }
}

/** Personal area keys are user IDs, channel area keys are channel IDs. */
export const isUserKey = (key: string) => key.startsWith("U") || key.startsWith("W");
