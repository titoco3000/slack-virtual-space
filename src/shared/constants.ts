/** Office size in tiles (square). */
export const MAP_SIZE = 200;
/** Size of the map before it shrank. Coordinates written for it are scaled down on read. */
export const LEGACY_MAP_SIZE = 1000;
/** Side of a user's personal area in tiles. */
export const PERSONAL_AREA_SIZE = 5;
/** Channel area size limits in tiles. */
export const CHANNEL_AREA_MIN = 3;
export const CHANNEL_AREA_MAX = 50;

/** "Less than 3 tiles away" (Chebyshev) joins a proximity group. */
export const PROXIMITY_JOIN = 2;
/** Already grouped users stay grouped until they are farther than this. */
export const PROXIMITY_LEAVE = 4;

/** Zone changes must hold this long before a huddle is joined or left. */
export const ZONE_DEBOUNCE_MS = 500;
/** Retry joining a huddle we may not be invited to yet. */
export const JOIN_RETRY_MS = 3000;
/** Don't knock on the same huddle more often than this. */
export const KNOCK_RETRY_MS = 20_000;

/** Keyboard walking speed. */
export const STEPS_PER_SECOND = 8;
/** Minimum interval between position updates while walking with the keyboard. */
export const KEY_SYNC_INTERVAL_MS = 1500;

/** The state channel: positions, and where the canvas is. */
export const STATE_CHANNEL = "virtual-space";
/** Canvas with the map's areas and tiles. */
export const MAP_CANVAS_TITLE = "Virtual Space map data - do not edit or delete";
/** Shown at the top of that canvas. Plain words only: it is compared with what Slack returns. */
export const MAP_CANVAS_NOTE = [
  "This canvas stores the office map of the Virtual Space extension: who has which area, and the floors, walls and furniture that everyone sees.",
  "Please do not edit or delete it. To change the map, open Map in the left sidebar of Slack and choose Edit, then Edit map.",
  "The codes below are the map itself: one line per area, then one line per row of tiles.",
];
