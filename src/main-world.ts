/**
 * Runs in the page's own JS world at document_start, before Slack boots.
 *
 * Wraps window.WebSocket to observe Slack's realtime connection (wss-primary/backup.slack.com):
 * - forwards the events we care about to the content script;
 * - adds the map's user IDs to Slack's outgoing `presence_sub`. That message replaces the
 *   subscription list, so sending our own would break Slack's presence; we take the union instead.
 */
import { FORWARDED_EVENTS, FROM_CONTENT, FROM_MAIN, type ContentToMain, type MainToContent } from "./slack/bridge";

const NativeWebSocket = window.WebSocket;
const isSlackRealtime = (url: string) => /^wss:\/\/wss-(primary|backup)\.slack\.com\//.test(url);

let primary: WebSocket | null = null;
let slackPresenceIds: string[] = [];
let mapPresenceIds = new Set<string>();
let ownSubId = 900_000;
let watchedFile: string | null = null;

type WithoutSource<T> = T extends unknown ? Omit<T, "source"> : never;
type Payload = WithoutSource<MainToContent>;
const post = (msg: Payload) => window.postMessage({ source: FROM_MAIN, ...msg }, location.origin);

const union = () => [...new Set([...slackPresenceIds, ...mapPresenceIds])];

/** Slack sends a canvas's events only to connections that asked for them. */
function watchFile() {
  if (!watchedFile || primary?.readyState !== NativeWebSocket.OPEN) return;
  NativeWebSocket.prototype.send.call(primary, JSON.stringify({ type: "temp_channel_sub", channel_id: watchedFile, id: ownSubId++ }));
}

class HookedWebSocket extends NativeWebSocket {
  constructor(url: string | URL, protocols?: string | string[]) {
    super(url, protocols);
    if (!isSlackRealtime(String(url))) return;
    primary = this;
    this.addEventListener("open", () => {
      post({ type: "ws-open" });
      watchFile();
    });
    this.addEventListener("message", (e: MessageEvent) => {
      if (typeof e.data !== "string") return;
      // Cheap pre-filter before parsing every frame.
      const m = /^\{\s*"type"\s*:\s*"([a-z_]+)"/.exec(e.data);
      if (m && !FORWARDED_EVENTS.has(m[1]!)) return;
      try {
        const event = JSON.parse(e.data);
        if (event && FORWARDED_EVENTS.has(event.type)) post({ type: "ws-event", event });
      } catch {
        // not JSON
      }
    });
  }

  override send(data: Parameters<WebSocket["send"]>[0]): void {
    if (this === primary && typeof data === "string" && data.includes('"presence_sub"')) {
      try {
        const msg = JSON.parse(data);
        if (msg.type === "presence_sub" && Array.isArray(msg.ids)) {
          slackPresenceIds = msg.ids;
          msg.ids = union();
          data = JSON.stringify(msg);
        }
      } catch {
        // leave as is
      }
    }
    super.send(data);
  }
}

window.WebSocket = HookedWebSocket as typeof WebSocket;

window.addEventListener("message", (e: MessageEvent<ContentToMain>) => {
  if (e.source !== window || e.data?.source !== FROM_CONTENT) return;
  if (e.data.type === "watch-file") {
    watchedFile = e.data.file;
    watchFile();
  } else if (e.data.type === "presence-ids") {
    const next = new Set(e.data.ids);
    const changed = next.size !== mapPresenceIds.size || [...next].some((id) => !mapPresenceIds.has(id));
    mapPresenceIds = next;
    if (changed && primary?.readyState === NativeWebSocket.OPEN) {
      NativeWebSocket.prototype.send.call(primary, JSON.stringify({ type: "presence_sub", ids: union(), id: ownSubId++ }));
    }
  }
});
