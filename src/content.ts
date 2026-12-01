/**
 * Content script (isolated world) on app.slack.com. Builds the API client from the page's
 * session, receives realtime events from main-world.ts and mounts the UI.
 */
import { App } from "./app";
import { FROM_CONTENT, FROM_MAIN, type ContentToMain, type MainToContent, type SlackEvent } from "./slack/bridge";
import { connect } from "./slack/api";
import { HuddleBar } from "./ui/huddle-bar";
import { Sidebar } from "./ui/sidebar";
import { injectStyles } from "./ui/styles";
import { MapView } from "./ui/view";

// Buffer events that arrive before the app is ready (e.g. `hello`).
const early: SlackEvent[] = [];
let app: App | null = null;

window.addEventListener("message", (e: MessageEvent<MainToContent>) => {
  if (e.source !== window || e.data?.source !== FROM_MAIN) return;
  if (e.data.type !== "ws-event") return;
  if (app) app.handle(e.data.event);
  else early.push(e.data.event);
});

const toMain = (msg: Omit<ContentToMain, "source">) => window.postMessage({ source: FROM_CONTENT, ...msg }, location.origin);

async function waitForSlack() {
  // The client is up once the tab rail or the workspace exists and localConfig has a token.
  for (let i = 0; i < 120; i++) {
    if (localStorage.getItem("localConfig_v2") && document.querySelector(".p-client, [role=tablist], .p-tab_rail")) return;
    await new Promise((r) => setTimeout(r, 500));
  }
}

async function main() {
  if (!location.pathname.startsWith("/client/")) return;
  await waitForSlack();
  injectStyles();

  const { api, userId } = await connect();
  const instance = new App(api, userId);
  const view = new MapView(instance);
  new Sidebar(view.root, (open) => view.setOpen(open));
  new HuddleBar(instance);

  app = instance;
  for (const e of early.splice(0)) instance.handle(e);
  await instance.start((ids) => toMain({ type: "presence-ids", ids }));
}

main().catch((e) => console.error("[virtual-space]", e));
