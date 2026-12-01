/** Office size in tiles (square). */
export const MAP_SIZE = 1000;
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
/** Claims for pool channels without an active huddle expire after this. */
export const CLAIM_TTL_S = 60;

/** Keyboard walking speed. */
export const STEPS_PER_SECOND = 8;
/** Minimum interval between position updates while walking with the keyboard. */
export const KEY_SYNC_INTERVAL_MS = 1500;

/** Slack channel names. */
export const STATE_CHANNEL = "virtual-space";
export const POOL_PREFIX = "vs-huddle-";
export const POOL_SIZE = 10;
export const poolChannelName = (i: number) => `${POOL_PREFIX}${String(i + 1).padStart(2, "0")}`;
