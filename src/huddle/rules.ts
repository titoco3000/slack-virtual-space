import { CLAIM_TTL_S, PROXIMITY_JOIN, PROXIMITY_LEAVE } from "../shared/constants";
import { chebyshev, rectContains, type Point } from "../map/geometry";
import { tsSeconds, type Area, type Claim } from "../state/store";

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
  huddles: Map<string, ActiveHuddle>;
  claims: Map<string, Claim>;
  pool: string[];
  current: CurrentHuddle | null;
  /** My proximity group from the previous evaluation (hysteresis). */
  prevGroup: Set<string>;
  /** Channels whose huddle we can't join (private, not a member). */
  locked?: Set<string>;
  nowS: number;
}

export type Action =
  | { type: "none" }
  | { type: "join"; channel: string }
  | { type: "start"; channel: string; claimZone?: ZoneKey }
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

const claimFresh = (c: Claim, input: RulesInput) =>
  input.huddles.has(c.channel) || input.nowS - tsSeconds(c.ts) < CLAIM_TTL_S;

function validClaims(input: RulesInput): Claim[] {
  const pool = new Set(input.pool);
  return [...input.claims.values()].filter((c) => pool.has(c.channel) && claimFresh(c, input));
}

function freePoolChannel(input: RulesInput): string | null {
  const claimed = new Set(validClaims(input).map((c) => c.channel));
  return input.pool.find((ch) => !input.huddles.has(ch) && !claimed.has(ch)) ?? null;
}

/** Huddle channel already serving this zone, if any. */
function zoneHuddle(zone: ZoneKey, group: Set<string>, input: RulesInput): string | null {
  if (zone.startsWith("channel:")) {
    const ch = zone.slice("channel:".length);
    return input.huddles.has(ch) ? ch : null;
  }
  const claims = validClaims(input);
  if (zone.startsWith("area:")) {
    const c = claims
      .filter((cl) => cl.zone === zone)
      .sort((a, b) => Number(input.huddles.has(b.channel)) - Number(input.huddles.has(a.channel)))[0];
    return c?.channel ?? null;
  }
  if (zone === "group") {
    // Pool huddles that a group member is in, or just claimed for a group.
    const score = new Map<string, number>();
    for (const c of claims) {
      if (c.zone !== "group") continue;
      const members = input.huddles.get(c.channel)?.participants.filter((u) => group.has(u) && u !== input.me) ?? [];
      const claimedByMember = group.has(c.user) && c.user !== input.me;
      if (members.length === 0 && !claimedByMember) continue;
      score.set(c.channel, input.huddles.get(c.channel)?.participants.length ?? 0);
    }
    const best = [...score.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];
    return best?.[0] ?? null;
  }
  return null;
}

/** Other users in my zone. */
function othersInZone(zone: ZoneKey, group: Set<string>, input: RulesInput): string[] {
  if (zone === "group") return [...group].filter((u) => u !== input.me);
  if (zone === "none") return [];
  const area = input.areas.find((a) => areaZone(a) === zone);
  if (!area) return [];
  return [...input.positions.entries()].filter(([u, p]) => u !== input.me && rectContains(area.rect, p)).map(([u]) => u);
}

/** Decide what this client should do with its own huddle. Pure; each client runs it for itself. */
export function evaluate(input: RulesInput): RulesResult {
  const myPos = input.positions.get(input.me);
  const leaveOrNothing = (): Action =>
    input.current?.managed ? { type: "leave" } : { type: "none" };

  if (!myPos) return { zone: "none", group: new Set(), action: leaveOrNothing() };

  const group = proximityGroup(input.me, input.positions, input.areas, input.prevGroup);
  const zone: ZoneKey = zoneOf(myPos, input.areas) ?? (group.size > 1 ? "group" : "none");
  const result = (action: Action): RulesResult => ({ zone, group, action });

  // The user is in a huddle they started outside the map: leave it alone.
  if (input.current && !input.current.managed) return result({ type: "none" });
  if (zone === "none") return result(leaveOrNothing());

  if (zone.startsWith("channel:") && input.locked?.has(zone.slice("channel:".length))) {
    return result(leaveOrNothing());
  }

  const existing = zoneHuddle(zone, group, input);
  if (existing) {
    return result(input.current?.channel === existing ? { type: "none" } : { type: "join", channel: existing });
  }

  const others = othersInZone(zone, group, input);
  if (others.length === 0) return result(leaveOrNothing());

  if (zone.startsWith("channel:")) {
    // rooms.join on a channel joins its huddle if one started meanwhile, so racing is harmless.
    return result({ type: "start", channel: zone.slice("channel:".length) });
  }

  // Pool zones: only the lowest user ID starts, the others join when the claim shows up.
  const starter = [input.me, ...others].sort()[0];
  if (starter !== input.me) return result(leaveOrNothing());
  const channel = freePoolChannel(input);
  if (!channel) return result(leaveOrNothing());
  return result({ type: "start", channel, claimZone: zone });
}
