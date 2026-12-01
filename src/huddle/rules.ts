import { PROXIMITY_JOIN, PROXIMITY_LEAVE } from "../shared/constants";
import { chebyshev, rectContains, type Point } from "../map/geometry";
import type { Area } from "../state/store";

/**
 * Huddle rules, without any extra channels:
 *
 * - Channel areas use the channel's own huddle.
 * - Proximity groups and personal areas use DM huddles. When nobody in the zone is in a huddle,
 *   the two lowest user IDs meet in their DM: the lowest starts it, the other joins (they are a
 *   DM member, so rooms.join works). Everyone else in the zone gets invited by the lowest
 *   participant and joins.
 *
 * Each client runs this for itself only.
 */

/** "area:<U>", "channel:<C>", "group" or "none". */
export type ZoneKey = string;

export interface ActiveHuddle {
  channel: string;
  participants: string[];
}

export interface CurrentHuddle {
  channel: string;
  /** Joined by the map. Huddles the user started from normal Slack are never touched. */
  managed: boolean;
}

export interface RulesInput {
  me: string;
  /** Positions of online users, including me. */
  positions: Map<string, Point>;
  areas: Area[];
  /** Known active huddles: visible to us (tracker) or announced in MAP messages. */
  huddles: Map<string, ActiveHuddle>;
  /** Users in a huddle started outside the map; never pulled in or rung. */
  busy: Set<string>;
  current: CurrentHuddle | null;
  /** My proximity group from the previous evaluation (hysteresis). */
  prevGroup: Set<string>;
  /** Channels whose huddle we can't join (private, not a member). */
  locked?: Set<string>;
}

export type Action =
  | { type: "none" }
  /** rooms.join on a channel: starts its huddle or joins the running one. */
  | { type: "join"; channel: string }
  /** Start a huddle in the DM with this user. */
  | { type: "start-dm"; with: string }
  /** I'm the host of the zone's huddle; invite these zone members. */
  | { type: "invite"; channel: string; users: string[] }
  | { type: "leave" };

export interface RulesResult {
  zone: ZoneKey;
  group: Set<string>;
  action: Action;
}

export function areaZone(a: Area): ZoneKey {
  return a.kind === "user" ? `area:${a.key}` : `channel:${a.key}`;
}

export function zoneOf(p: Point, areas: Area[]): ZoneKey | null {
  const a = areas.find((ar) => rectContains(ar.rect, p));
  return a ? areaZone(a) : null;
}

/** Connected component of `me` among users outside areas. Includes me; size 1 means alone. */
export function proximityGroup(
  me: string,
  positions: Map<string, Point>,
  areas: Area[],
  prevGroup: Set<string> = new Set(),
): Set<string> {
  const outside = [...positions.entries()].filter(([, p]) => zoneOf(p, areas) === null);
  const group = new Set<string>();
  if (!outside.some(([u]) => u === me)) return group;
  group.add(me);
  const queue = [me];
  while (queue.length > 0) {
    const u = queue.shift()!;
    const pu = positions.get(u)!;
    for (const [v, pv] of outside) {
      if (group.has(v)) continue;
      const d = chebyshev(pu, pv);
      const sticky = prevGroup.has(u) && prevGroup.has(v);
      if (d <= PROXIMITY_JOIN || (sticky && d <= PROXIMITY_LEAVE)) {
        group.add(v);
        queue.push(v);
      }
    }
  }
  return group;
}

/** Everyone in my zone, me included. */
function zoneUsers(zone: ZoneKey, group: Set<string>, input: RulesInput): Set<string> {
  if (zone === "group") return group;
  const area = input.areas.find((a) => areaZone(a) === zone);
  if (!area) return new Set([input.me]);
  return new Set([...input.positions].filter(([, p]) => rectContains(area.rect, p)).map(([u]) => u));
}

const bySizeThenId = (a: ActiveHuddle, b: ActiveHuddle) =>
  b.participants.length - a.participants.length || (a.channel < b.channel ? -1 : 1);

/**
 * The huddle serving a DM-based zone: one whose participants are all in the zone. A huddle with
 * someone outside the zone belongs elsewhere. When groups merge, the biggest one wins.
 */
function zoneHuddle(users: Set<string>, input: RulesInput): ActiveHuddle | null {
  const candidates = [...input.huddles.values()].filter(
    (h) => h.participants.length > 0 && h.participants.every((u) => users.has(u)),
  );
  return candidates.sort(bySizeThenId)[0] ?? null;
}

export function evaluate(input: RulesInput): RulesResult {
  const myPos = input.positions.get(input.me);
  const leaveOrNothing = (): Action => (input.current?.managed ? { type: "leave" } : { type: "none" });
  if (!myPos) return { zone: "none", group: new Set(), action: leaveOrNothing() };

  const group = proximityGroup(input.me, input.positions, input.areas, input.prevGroup);
  const zone: ZoneKey = zoneOf(myPos, input.areas) ?? (group.size > 1 ? "group" : "none");
  const result = (action: Action): RulesResult => ({ zone, group, action });

  if (input.current && !input.current.managed) return result({ type: "none" });
  if (zone === "none") return result(leaveOrNothing());

  const users = zoneUsers(zone, group, input);
  const inSomeHuddle = new Set([...input.huddles.values()].flatMap((h) => h.participants));

  if (zone.startsWith("channel:")) {
    const channel = zone.slice("channel:".length);
    if (input.locked?.has(channel)) return result(leaveOrNothing());
    if (input.huddles.has(channel)) {
      return result(input.current?.channel === channel ? { type: "none" } : { type: "join", channel });
    }
    // rooms.join starts it; if two people race, the second simply joins.
    const others = [...users].filter((u) => u !== input.me && !input.busy.has(u));
    return result(others.length > 0 ? { type: "join", channel } : leaveOrNothing());
  }

  const huddle = zoneHuddle(users, input);
  // Zone members free to join: not busy elsewhere, not in some unrelated huddle.
  const free = [...users].filter(
    (u) => u !== input.me && !input.busy.has(u) && (!inSomeHuddle.has(u) || huddle?.participants.includes(u)),
  );

  if (huddle) {
    if (input.current?.channel !== huddle.channel) return result({ type: "join", channel: huddle.channel });
    const host = [...huddle.participants].sort()[0];
    const missing = free.filter((u) => !huddle.participants.includes(u));
    if (host === input.me && missing.length > 0) {
      return result({ type: "invite", channel: huddle.channel, users: missing.sort() });
    }
    return result({ type: "none" });
  }

  if (free.length === 0) return result(leaveOrNothing());
  const [first, second] = [input.me, ...free].sort();
  if (first === input.me) return result({ type: "start-dm", with: second! });
  // The lowest ID starts it; I join once it shows up.
  return result(leaveOrNothing());
}
