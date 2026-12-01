import type { SlackEvent } from "../slack/bridge";
import type { HuddleInfo } from "../slack/api";
import type { ActiveHuddle } from "./rules";

interface Room {
  id: string;
  channels?: string[];
  participants?: string[];
  has_ended?: boolean;
}

/** Active huddles per channel, from huddles/info and sh_room_* events. */
export class HuddleTracker {
  huddles = new Map<string, ActiveHuddle & { roomId: string }>();
  private listeners = new Set<() => void>();

  onChange(fn: () => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    for (const fn of this.listeners) fn();
  }

  load(infos: HuddleInfo[]) {
    for (const h of infos) {
      this.huddles.set(h.channel_id, { channel: h.channel_id, roomId: h.call_id, participants: h.active_members });
    }
    this.emit();
  }

  handle(e: SlackEvent): boolean {
    if (!e.type.startsWith("sh_room_")) return false;
    const room = e.room as Room | undefined;
    const channel = room?.channels?.[0];
    if (!room || !channel) return false;
    if (room.has_ended) this.huddles.delete(channel);
    else this.huddles.set(channel, { channel, roomId: room.id, participants: room.participants ?? [] });
    this.emit();
    return true;
  }

  /** Channel of the huddle a user is in, if any. */
  huddleOf(user: string): string | undefined {
    for (const h of this.huddles.values()) if (h.participants.includes(user)) return h.channel;
    return undefined;
  }

  /** Huddles with at least one participant; empty rooms linger after the last person leaves. */
  active(): Map<string, ActiveHuddle> {
    return new Map([...this.huddles].filter(([, h]) => h.participants.length > 0));
  }
}
