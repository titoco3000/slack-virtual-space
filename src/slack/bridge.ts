/** Messages between the main-world hook and the content script, via window.postMessage. */

export const FROM_MAIN = "vs-main";
export const FROM_CONTENT = "vs-content";

export type MainToContent =
  | { source: typeof FROM_MAIN; type: "ws-open" }
  | { source: typeof FROM_MAIN; type: "ws-event"; event: SlackEvent };

export type ContentToMain =
  | { source: typeof FROM_CONTENT; type: "presence-ids"; ids: string[] }
  /** Ask for the realtime events of a canvas. */
  | { source: typeof FROM_CONTENT; type: "watch-file"; file: string };

/** Loose shape of a realtime event; narrowed where used. */
export interface SlackEvent {
  type: string;
  subtype?: string;
  [k: string]: unknown;
}

/** Event types forwarded from the page's WebSocket. Everything else is dropped in the page. */
export const FORWARDED_EVENTS = new Set([
  "hello",
  "message",
  "presence_change",
  "sh_room_join",
  "sh_room_leave",
  "sh_room_update",
  "user_huddle_changed",
  "huddle_invite",
  "huddle_invite_cancel",
  "room_update",
  "ended_huddle_update",
  "document_update",
]);
