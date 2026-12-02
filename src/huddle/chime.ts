/**
 * Huddle media through our own Amazon Chime session (plan path B).
 *
 * `rooms.join` returns a Chime meeting + attendee (Slack's client uses amazon-chime-sdk-js
 * 3.33.0, the same version we bundle). We join it here, inside the Slack tab, and draw our own
 * huddle controls. Leaving needs no Slack call: stopping the session closes signaling and the
 * peer connection, and Slack broadcasts `sh_room_leave` (see docs/huddles.md).
 *
 * Camera and screen share use Chime's standard video tiles and content share (a second attendee
 * `<attendeeId>#content`). The UI binds tiles to its own <video> elements with `bindVideo`.
 */
import {
  ConsoleLogger,
  DefaultDeviceController,
  DefaultMeetingSession,
  LogLevel,
  MeetingSessionConfiguration,
  type AudioVideoObserver,
  type ContentShareObserver,
  type MeetingSession,
  type VideoTileState,
} from "amazon-chime-sdk-js";
import type { FreeWilly, SlackApi } from "../slack/api";

/** A video stream in the call: someone's camera or a screen share. */
export interface VideoTile {
  id: number;
  user: string;
  /** Screen share rather than camera. */
  content: boolean;
  local: boolean;
  /** Video size in pixels, 0 until known. */
  width: number;
  height: number;
}

export interface HuddleCallState {
  channel: string;
  connection: "connecting" | "connected" | "poor";
  muted: boolean;
  /** Not hearing the call (output muted). */
  deafened: boolean;
  camera: boolean;
  sharing: boolean;
  /** Slack user IDs present in the call, from Chime's ExternalUserId (<team>-<room>-<user>). */
  attendees: Set<string>;
  speaking: Set<string>;
  /** Attendees whose microphone is muted. */
  mutedUsers: Set<string>;
  tiles: Map<number, VideoTile>;
}

/** ExternalUserId is <team>-<room>-<user>, sometimes with a -<session> or #content suffix. */
const userOf = (externalUserId?: string | null) => externalUserId?.split("#")[0]?.split("-")[2];

export class ChimeHuddle {
  private session: MeetingSession | null = null;
  private audio: HTMLAudioElement;
  private listeners = new Set<(s: HuddleCallState | null) => void>();
  state: HuddleCallState | null = null;

  constructor(
    private readonly api: SlackApi,
    private readonly me: string,
  ) {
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
    this.state = {
      channel,
      connection: "connecting",
      muted: false,
      deafened: false,
      camera: false,
      sharing: false,
      attendees: new Set(),
      speaking: new Set(),
      mutedUsers: new Set(),
      tiles: new Map(),
    };
    this.audio.muted = false;

    const av = session.audioVideo;
    av.realtimeSubscribeToAttendeeIdPresence((attendeeId, present, externalUserId) => {
      const user = userOf(externalUserId);
      // The content share attendee is the sharer's screen, not another person.
      if (!user || !this.state || attendeeId.endsWith("#content")) return;
      if (present) this.state.attendees.add(user);
      else {
        this.state.attendees.delete(user);
        this.state.speaking.delete(user);
        this.state.mutedUsers.delete(user);
      }
      this.emit();
      if (present) {
        av.realtimeSubscribeToVolumeIndicator(attendeeId, (_id, volume, muted) => {
          const st = this.state;
          if (!st) return;
          const before = `${st.speaking.has(user)}${st.mutedUsers.has(user)}`;
          if (volume !== null) toggle(st.speaking, user, volume > 0.1);
          if (muted !== null) toggle(st.mutedUsers, user, muted);
          if (before !== `${st.speaking.has(user)}${st.mutedUsers.has(user)}`) this.emit();
        });
      }
    });

    const setConnection = (c: HuddleCallState["connection"]) => {
      if (this.session !== session || !this.state || this.state.connection === c) return;
      this.state.connection = c;
      this.emit();
    };
    const observer: AudioVideoObserver = {
      audioVideoDidStart: () => setConnection("connected"),
      audioVideoDidStartConnecting: (reconnecting) => reconnecting && setConnection("connecting"),
      connectionDidBecomePoor: () => setConnection("poor"),
      connectionDidBecomeGood: () => setConnection("connected"),
      audioVideoDidStop: () => {
        if (this.session === session) {
          this.session = null;
          this.state = null;
          this.emit();
        }
      },
      videoTileDidUpdate: (t: VideoTileState) => {
        const user = t.localTile ? this.me : userOf(t.boundExternalUserId);
        if (!this.state || t.tileId === null || !user || !t.boundAttendeeId) return;
        this.state.tiles.set(t.tileId, {
          id: t.tileId,
          user,
          content: t.isContent,
          local: t.localTile,
          width: t.videoStreamContentWidth ?? 0,
          height: t.videoStreamContentHeight ?? 0,
        });
        this.emit();
      },
      videoTileWasRemoved: (tileId: number) => {
        if (this.state?.tiles.delete(tileId)) this.emit();
      },
    };
    av.addObserver(observer);
    const shareObserver: ContentShareObserver = {
      contentShareDidStop: () => {
        // Also fires when the user stops sharing from the browser's own bar.
        if (this.session !== session || !this.state) return;
        this.state.sharing = false;
        this.emit();
      },
    };
    av.addContentShareObserver(shareObserver);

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
    const av = session.audioVideo;
    av.stopContentShare();
    av.stopLocalVideoTile();
    av.stop();
    await av.stopVideoInput().catch(() => {});
    await av.stopAudioInput();
    this.emit();
  }

  /** Attach a tile's stream to a <video> element the UI owns. */
  bindVideo(tileId: number, el: HTMLVideoElement) {
    this.session?.audioVideo.bindVideoElement(tileId, el);
  }

  toggleDeafen(): void {
    if (!this.state) return;
    this.state.deafened = !this.state.deafened;
    this.audio.muted = this.state.deafened;
    this.emit();
  }

  async toggleCamera(): Promise<void> {
    const session = this.session;
    if (!session || !this.state) return;
    const av = session.audioVideo;
    if (this.state.camera) {
      av.stopLocalVideoTile();
      await av.stopVideoInput();
      if (this.state) this.state.camera = false;
    } else {
      const cams = await av.listVideoInputDevices();
      if (!cams[0]) throw new Error("No camera found");
      await av.startVideoInput(cams[0].deviceId);
      if (this.session !== session || !this.state) return void (await av.stopVideoInput());
      av.startLocalVideoTile();
      this.state.camera = true;
    }
    this.emit();
  }

  async toggleShare(): Promise<void> {
    const session = this.session;
    if (!session || !this.state) return;
    const av = session.audioVideo;
    if (this.state.sharing) {
      av.stopContentShare();
      this.state.sharing = false;
    } else {
      await av.startContentShareFromScreenCapture(); // rejects if the user cancels the picker
      if (this.session !== session || !this.state) return av.stopContentShare();
      this.state.sharing = true;
    }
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

function toggle<T>(set: Set<T>, value: T, on: boolean) {
  if (on) set.add(value);
  else set.delete(value);
}
