/**
 * Huddle media through our own Amazon Chime session (plan path B).
 *
 * `rooms.join` returns a Chime meeting + attendee (Slack's client uses amazon-chime-sdk-js
 * 3.33.0, the same version we bundle). We join it here, inside the Slack tab, and draw our own
 * huddle controls. Leaving needs no Slack call: stopping the session closes signaling and the
 * peer connection, and Slack broadcasts `sh_room_leave` (see docs/huddles.md).
 */
import {
  ConsoleLogger,
  DefaultDeviceController,
  DefaultMeetingSession,
  LogLevel,
  MeetingSessionConfiguration,
  type AudioVideoObserver,
  type MeetingSession,
} from "amazon-chime-sdk-js";
import type { FreeWilly, SlackApi } from "../slack/api";

export interface HuddleCallState {
  channel: string;
  muted: boolean;
  /** Slack user IDs present in the call, from Chime's ExternalUserId (<team>-<room>-<user>). */
  attendees: Set<string>;
  speaking: Set<string>;
}

export class ChimeHuddle {
  private session: MeetingSession | null = null;
  private audio: HTMLAudioElement;
  private listeners = new Set<(s: HuddleCallState | null) => void>();
  state: HuddleCallState | null = null;

  constructor(private readonly api: SlackApi) {
    this.audio = document.createElement("audio");
    this.audio.autoplay = true;
    this.audio.style.display = "none";
    document.body.append(this.audio);
  }

  onChange(fn: (s: HuddleCallState | null) => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    for (const fn of this.listeners) fn(this.state);
  }

  get channel() {
    return this.state?.channel ?? null;
  }

  /**
   * Join the huddle in `channel`. Without `creds`, rooms.join starts or joins it (needs channel
   * membership). With `creds` (from a huddle_invite or an accepted knock) we connect directly.
   */
  async join(channel: string, creds?: FreeWilly): Promise<void> {
    if (this.state?.channel === channel) return;
    await this.leave();

    const { meeting, attendee } = creds ?? (await this.api.roomsJoin(channel)).call.free_willy;
    const logger = new ConsoleLogger("vs-chime", LogLevel.WARN);
    const config = new MeetingSessionConfiguration(meeting, attendee);
    const session = new DefaultMeetingSession(config, logger, new DefaultDeviceController(logger));
    this.session = session;
    this.state = { channel, muted: false, attendees: new Set(), speaking: new Set() };

    const av = session.audioVideo;
    // ExternalUserId is <team>-<room>-<user>, sometimes with a -<session> suffix.
    const userOf = (externalUserId?: string) => externalUserId?.split("-")[2];

    av.realtimeSubscribeToAttendeeIdPresence((attendeeId, present, externalUserId) => {
      const user = userOf(externalUserId);
      if (!user || !this.state) return;
      if (present) this.state.attendees.add(user);
      else this.state.attendees.delete(user);
      this.emit();
      if (present) {
        av.realtimeSubscribeToVolumeIndicator(attendeeId, (_id, volume) => {
          if (!this.state || volume === null) return;
          const was = this.state.speaking.has(user);
          if (volume > 0.1) this.state.speaking.add(user);
          else this.state.speaking.delete(user);
          if (was !== this.state.speaking.has(user)) this.emit();
        });
      }
    });

    const observer: AudioVideoObserver = {
      audioVideoDidStop: () => {
        if (this.session === session) {
          this.session = null;
          this.state = null;
          this.emit();
        }
      },
    };
    av.addObserver(observer);

    try {
      const mics = await av.listAudioInputDevices();
      await av.startAudioInput(mics[0]?.deviceId ?? "default");
      await av.bindAudioElement(this.audio);
      av.start();
    } catch (e) {
      // e.g. microphone permission denied: don't stay half-joined.
      this.session = null;
      this.state = null;
      av.stop();
      await av.stopAudioInput().catch(() => {});
      this.emit();
      throw e;
    }
    this.emit();
  }

  async leave(): Promise<void> {
    const session = this.session;
    if (!session) return;
    this.session = null;
    this.state = null;
    session.audioVideo.stop();
    await session.audioVideo.stopAudioInput();
    this.emit();
  }

  toggleMute(): void {
    if (!this.session || !this.state) return;
    const av = this.session.audioVideo;
    if (this.state.muted) av.realtimeUnmuteLocalAudio();
    else av.realtimeMuteLocalAudio();
    this.state.muted = !this.state.muted;
    this.emit();
  }
}
