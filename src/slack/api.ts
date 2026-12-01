/**
 * Client for Slack's internal web API, called from the content script on app.slack.com.
 * Uses the logged-in session: xoxc token in the body, `d` cookie sent by the browser.
 * Shapes come from the recordings in docs/http-api.md.
 */

/** A call we know exists but haven't recorded yet. See docs/recording.md, "Still to record". */
export class NotRecordedError extends Error {
  constructor(readonly what: string) {
    super(`${what} is not implemented yet (needs a recording)`);
  }
}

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
  profile?: { display_name?: string; real_name?: string; image_48?: string; image_72?: string };
}

export interface HuddleInfo {
  call_id: string;
  channel_id: string;
  active_members: string[];
}

/** `rooms.join` response: a Chime meeting + attendee in `call.free_willy`. */
export interface RoomsJoinResponse {
  call: { call_id: string; free_willy: { meeting: unknown; attendee: unknown } };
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
   * PLACEHOLDER: invite users to the huddle I'm in.
   * Needs recording 1 (send an invite from inside a huddle). Until then, people who walk up to a
   * DM huddle they're not a member of can't get in.
   */
  async inviteToHuddle(_roomId: string, _channel: string, _users: string[]): Promise<void> {
    throw new NotRecordedError("Inviting to a huddle");
  }

  /**
   * PLACEHOLDER: accept a huddle invite. Needs recording 2 (accept an invite).
   * Best guess until then: once invited, rooms.join on the huddle's channel lets us in, which is
   * what the join retry in the app does anyway.
   */
  acceptHuddleInvite(channel: string): Promise<RoomsJoinResponse> {
    return this.roomsJoin(channel);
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
