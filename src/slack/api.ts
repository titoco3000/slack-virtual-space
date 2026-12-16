/**
 * Client for Slack's internal web API, called from the content script on app.slack.com.
 * Uses the logged-in session: xoxc token in the body, `d` cookie sent by the browser.
 * Shapes come from the recordings in docs/http-api.md.
 */

export class SlackApiError extends Error {
  constructor(
    readonly method: string,
    readonly code: string,
  ) {
    super(`${method}: ${code}`);
  }
}

export interface SlackMessage {
  ts: string;
  user?: string;
  text?: string;
  subtype?: string;
}

export interface SlackChannel {
  id: string;
  name: string;
  is_private?: boolean;
  is_archived?: boolean;
  is_member?: boolean;
}

export interface SlackUser {
  id: string;
  name: string;
  real_name?: string;
  color?: string;
  deleted?: boolean;
  is_bot?: boolean;
  is_app_user?: boolean;
  /** Guests. */
  is_restricted?: boolean;
  is_ultra_restricted?: boolean;
  profile?: { display_name?: string; real_name?: string; image_48?: string; image_72?: string; image_original?: string };
}

export interface HuddleInfo {
  call_id: string;
  channel_id: string;
  active_members: string[];
}

/** Chime meeting + attendee, as Slack hands them out (rooms.join, huddle_invite, knock accepted). */
export interface FreeWilly {
  meeting: unknown;
  attendee: unknown;
}

/** `rooms.join` response: a Chime meeting + attendee in `call.free_willy`. */
export interface RoomsJoinResponse {
  call: { call_id: string; free_willy: FreeWilly };
  huddle: { id: string; channels: string[]; huddle_link: string };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const textBlocks = (text: string) =>
  JSON.stringify([{ type: "rich_text", elements: [{ type: "rich_text_section", elements: [{ type: "text", text }] }] }]);

export class SlackApi {
  /** Media region from the realtime `hello` event. */
  region = "us-east-1";

  constructor(
    readonly teamId: string,
    /** Workspace URL, e.g. https://acme.slack.com/ */
    readonly baseUrl: string,
    private readonly token: string,
  ) {}

  /** Classic API: POST multipart to <workspace>/api/<method>. */
  async call<T = Record<string, unknown>>(method: string, params: Record<string, string | number | boolean> = {}): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const body = new FormData();
      body.set("token", this.token);
      for (const [k, v] of Object.entries(params)) body.set(k, String(v));
      body.set("_x_mode", "online");
      body.set("_x_app_name", "client");
      // `_x_gantry=true` is what makes the workspace API answer with credentialed CORS for
      // app.slack.com; without it the response is `Allow-Origin: *` and the d cookie can't be sent
      // (auth fails with invalid_auth, or the browser blocks the request).
      const url = `${this.baseUrl}api/${method}?slack_route=${this.teamId}&_x_gantry=true&_x_app_name=client`;
      const res = await fetch(url, { method: "POST", body, credentials: "include" });
      const json = (await res.json().catch(() => ({ ok: false, error: `http_${res.status}` }))) as { ok: boolean; error?: string };
      if (json.ok) return json as T;
      if ((json.error === "ratelimited" || res.status === 429) && attempt < 3) {
        await sleep(1000 * (Number(res.headers.get("Retry-After")) || 3));
        continue;
      }
      throw new SlackApiError(method, json.error ?? "unknown_error");
    }
  }

  /** Edge API: POST JSON (as text/plain, no CORS preflight) to edgeapi.slack.com/cache/<team>/<path>. */
  async edge<T = Record<string, unknown>>(path: string, body: Record<string, unknown>): Promise<T> {
    const url = `https://edgeapi.slack.com/cache/${this.teamId}/${path}?_x_app_name=client`;
    // edgeapi allows credentials for https://app.slack.com.
    const res = await fetch(url, { method: "POST", body: JSON.stringify({ token: this.token, ...body }), credentials: "include" });
    const json = (await res.json().catch(() => ({ ok: false, error: `http_${res.status}` }))) as { ok: boolean; error?: string };
    if (!json.ok) throw new SlackApiError(`edge/${path}`, json.error ?? "unknown_error");
    return json as T;
  }

  /** Canvas endpoints: form-encoded, binary protobuf back. Used by canvas.ts. */
  async canvas(path: string, fields: Record<string, string>): Promise<Uint8Array> {
    const res = await fetch(`${this.baseUrl}canvas/-/${path}`, {
      method: "POST",
      body: new URLSearchParams({ ...fields, token: this.token }),
      credentials: "include",
    });
    if (!res.ok) throw new SlackApiError(`canvas/${path}`, (await res.text()).slice(0, 100) || `http_${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  }

  /** Uploads a file and shares it in a channel. Returns its ID. */
  async uploadFile(channel: string, file: Blob, name: string): Promise<string> {
    const { upload_url, file_id } = await this.call<{ upload_url: string; file_id: string }>("files.getUploadURLExternal", {
      filename: name,
      length: file.size,
    });
    // slice() drops the file's type: with one, such as application/zip, the browser asks the server
    // for permission first (CORS) and the upload fails.
    const res = await fetch(upload_url, { method: "POST", body: file.slice() });
    if (!res.ok) throw new SlackApiError("file upload", `http_${res.status}`);
    await this.call("files.completeUploadExternal", { files: JSON.stringify([{ id: file_id, title: name }]), channel_id: channel });
    return file_id;
  }

  async downloadFile(id: string): Promise<Blob> {
    const { file } = await this.call<{ file: { url_private: string } }>("files.info", { file: id });
    const res = await fetch(file.url_private, { credentials: "include" });
    if (!res.ok) throw new SlackApiError("file download", `http_${res.status}`);
    return res.blob();
  }

  authTest() {
    return this.call<{ user_id: string; team_id: string; url: string }>("auth.test");
  }

  async postMessage(channel: string, text: string): Promise<SlackMessage> {
    const r = await this.call<{ ts: string; message: SlackMessage }>("chat.postMessage", {
      channel,
      type: "message",
      blocks: textBlocks(text),
      client_msg_id: crypto.randomUUID(),
      unfurl: "[]",
      client_context_team_id: this.teamId,
    });
    return r.message;
  }

  async updateMessage(channel: string, ts: string, text: string): Promise<void> {
    await this.call("chat.update", { channel, ts, blocks: textBlocks(text), client_context_team_id: this.teamId });
  }

  async deleteMessage(channel: string, ts: string): Promise<void> {
    await this.call("chat.delete", { channel, ts });
  }

  /** Whole channel history (top-level messages), oldest first. */
  async history(channel: string): Promise<SlackMessage[]> {
    const out: SlackMessage[] = [];
    let latest: string | undefined;
    for (let page = 0; page < 50; page++) {
      const params: Record<string, string | number | boolean> = { channel, limit: 200, no_user_profile: true };
      if (latest) params.latest = latest;
      const r = await this.call<{ messages: SlackMessage[]; has_more: boolean }>("conversations.history", params);
      out.push(...r.messages);
      if (!r.has_more || r.messages.length === 0) break;
      latest = r.messages.at(-1)!.ts;
    }
    return out.reverse();
  }

  async searchChannels(query: string): Promise<SlackChannel[]> {
    const r = await this.edge<{ results: SlackChannel[] }>("channels/search", {
      query,
      count: 24,
      fuzz: 1,
      check_membership: true,
    });
    return r.results.filter((c) => !c.is_archived);
  }

  async findChannel(name: string): Promise<SlackChannel | undefined> {
    return (await this.searchChannels(name)).find((c) => c.name === name);
  }

  async createChannel(name: string, isPrivate = false): Promise<SlackChannel> {
    const r = await this.call<{ channel: SlackChannel }>("conversations.create", {
      name,
      validate_name: true,
      is_private: isPrivate,
      team_id: this.teamId,
    });
    return r.channel;
  }

  async joinChannel(channel: string): Promise<void> {
    await this.call("conversations.join", { channel });
  }

  async channelInfo(ids: string[]): Promise<SlackChannel[]> {
    if (ids.length === 0) return [];
    const r = await this.edge<{ results: SlackChannel[]; member_channels?: string[] }>("channels/info", {
      check_membership: true,
      updated_ids: Object.fromEntries(ids.map((id) => [id, 0])),
    });
    const members = new Set(r.member_channels ?? []);
    return r.results.map((c) => ({ ...c, is_member: c.is_member ?? members.has(c.id) }));
  }

  /** Every workspace member (public users.list; verified with the session token). */
  async usersList(): Promise<SlackUser[]> {
    const out: SlackUser[] = [];
    let cursor = "";
    for (let page = 0; page < 50; page++) {
      const params: Record<string, string | number> = { limit: 200 };
      if (cursor) params.cursor = cursor;
      const r = await this.call<{ members: SlackUser[]; response_metadata?: { next_cursor?: string } }>("users.list", params);
      out.push(...r.members);
      cursor = r.response_metadata?.next_cursor ?? "";
      if (!cursor) break;
    }
    return out;
  }

  async usersInfo(ids: string[]): Promise<SlackUser[]> {
    if (ids.length === 0) return [];
    const r = await this.edge<{ results: SlackUser[] }>("users/info", {
      check_interaction: true,
      include_profile_only_users: true,
      updated_ids: Object.fromEntries(ids.map((id) => [id, 0])),
    });
    return r.results;
  }

  async huddlesInfo(channelIds: string[]): Promise<HuddleInfo[]> {
    if (channelIds.length === 0) return [];
    const r = await this.edge<{ huddles: HuddleInfo[] }>("huddles/info", { channel_ids: channelIds });
    return r.huddles;
  }

  /**
   * DM channel with a user (created if needed). Public API shape, not recorded from the web
   * client: `conversations.open {users}` returns `channel.id`.
   */
  async openDm(user: string): Promise<string> {
    const r = await this.call<{ channel: { id: string } }>("conversations.open", { users: user, return_im: true });
    return r.channel.id;
  }

  /**
   * Ask to join a huddle we can't join directly. The host's client gets `room_update` with
   * `knocking_users`; on approval we get `room_update` with `knock_status: "accepted"` and our
   * Chime credentials in `free_willy`. Recorded 2026-12-01T20-13.
   */
  async knock(channel: string): Promise<{ is_huddle_active?: boolean }> {
    return this.call("huddles.knock", { channel_id: channel });
  }

  /** Host side: accept or decline a knock. */
  async answerKnock(huddleId: string, user: string, accept: boolean): Promise<void> {
    await this.call("huddles.knockResponse", { response: accept ? "accept" : "decline", user_id: user, huddle_id: huddleId });
  }

  /** Answer a `huddle_invite` ring. The client sends "joining_soon" right before joining. */
  async answerInvite(channel: string, roomId: string, response: "joining_soon" | "decline"): Promise<void> {
    await this.call("rooms.inviteResponse", { response, channel_id: channel, room_id: roomId });
  }

  /** Start or join the huddle in a channel. Media is up to the caller (Chime). */
  roomsJoin(channel: string): Promise<RoomsJoinResponse> {
    return this.call<RoomsJoinResponse>("rooms.join", { channel_id: channel, regions: this.region, multidevice: false });
  }
}

interface LocalConfig {
  teams?: Record<string, { token?: string; url?: string; user_id?: string }>;
}

/** Build the API client from the page's own session. */
export async function connect(): Promise<{ api: SlackApi; userId: string }> {
  const teamId = /\/client\/([TE][A-Z0-9]+)/.exec(location.pathname)?.[1];
  const config = JSON.parse(localStorage.getItem("localConfig_v2") ?? "{}") as LocalConfig;
  const teams = config.teams ?? {};
  const team = (teamId && teams[teamId]) || Object.values(teams)[0];
  const id = teamId ?? Object.keys(teams)[0];
  if (!team?.token || !id) throw new Error("No Slack session found in localStorage (localConfig_v2)");
  const base = team.url ?? "https://app.slack.com/";
  const api = new SlackApi(id, base.endsWith("/") ? base : `${base}/`, team.token);
  const auth = await api.authTest();
  return { api, userId: auth.user_id };
}
