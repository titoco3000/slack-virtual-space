/**
 * Content script (isolated world) on app.slack.com. Mounts the Map item right away, then builds
 * the API client from the page's session, receives realtime events from main-world.ts and mounts
 * the map. Startup errors are shown inside the Map view.
 */
import "./shims/process";
import { App } from "./app";
import { FROM_CONTENT, FROM_MAIN, type ContentToMain, type MainToContent, type SlackEvent } from "./slack/bridge";
import { connect } from "./slack/api";
import { HuddleBar } from "./ui/huddle-bar";
import { Sidebar } from "./ui/sidebar";
import { injectStyles } from "./ui/styles";
import { PeoplePanel } from "./ui/people";
import { MapView } from "./ui/view";

const log = (...args: unknown[]) => console.info("[virtual-space]", ...args);
log("content script loaded", location.pathname);

// Buffer events that arrive before the app is ready (e.g. `hello`).
const early: SlackEvent[] = [];
let app: App | null = null;

window.addEventListener("message", (e: MessageEvent<MainToContent>) => {
  if (e.source !== window || e.data?.source !== FROM_MAIN) return;
  if (e.data.type !== "ws-event") return;
  if (app) app.handle(e.data.event);
  else early.push(e.data.event);
});

// Dev: `window.postMessage({ source: "vs-dev", type: "reload" })` reloads the extension from dist/
// and then the page.
window.addEventListener("message", (e: MessageEvent<{ source?: string; type?: string }>) => {
  if (e.source !== window || e.data?.source !== "vs-dev" || e.data.type !== "reload") return;
  void chrome.runtime.sendMessage({ type: "vs-dev-reload" });
  setTimeout(() => location.reload(), 1000);
});

type WithoutSource<T> = T extends unknown ? Omit<T, "source"> : never;
const toMain = (msg: WithoutSource<ContentToMain>) => window.postMessage({ source: FROM_CONTENT, ...msg }, location.origin);

async function waitForBody() {
  while (!document.body) await new Promise((r) => setTimeout(r, 50));
}

async function waitForSession() {
  for (let i = 0; i < 120; i++) {
    if (localStorage.getItem("localConfig_v2")) return;
    await new Promise((r) => setTimeout(r, 500));
  }
}

function showMessage(root: HTMLElement, text: string) {
  const box = document.createElement("div");
  box.className = "vs-status";
  box.style.position = "static";
  box.style.margin = "24px";
  box.style.maxWidth = "none";
  box.textContent = text;
  root.replaceChildren(box);
}

async function main() {
  await waitForBody();
  injectStyles();

  const root = document.createElement("div");
  root.className = "vs-view";
  const peopleRoot = document.createElement("div");
  peopleRoot.className = "vs-people";
  document.body.append(root, peopleRoot);
  let view: MapView | null = null;
  let people: PeoplePanel | null = null;
  let meeting: HuddleBar | null = null;
  new Sidebar(root, peopleRoot, (open) => {
    view?.setOpen(open);
    people?.setOpen(open);
    meeting?.setMapOpen(open);
  });
  showMessage(root, "Connecting to Slack…");
  log("map item mounted");

  try {
    await waitForSession();
    const { api, userId } = await connect();
    log("connected as", userId, "team", api.teamId);
    const instance = new App(api, userId);
    view = new MapView(instance, root, peopleRoot);
    people = new PeoplePanel(instance, peopleRoot, (user) => {
      const tile = instance.motions.get(user)?.tile;
      if (!tile) return;
      view?.recenter();
      if (user !== instance.me) instance.walkTo({ x: tile.x + 1, y: tile.y });
    });
    // The Map item may have been opened while connecting.
    view.setOpen(root.classList.contains("vs-open"));
    people.setOpen(root.classList.contains("vs-open"));
    meeting = new HuddleBar(instance, root, peopleRoot);
    meeting.setMapOpen(root.classList.contains("vs-open"));
    app = instance;
    for (const e of early.splice(0)) instance.handle(e);
    await instance.start(
      (ids) => toMain({ type: "presence-ids", ids }),
      (file) => toMain({ type: "watch-file", file }),
    );
    log("ready");
  } catch (e) {
    console.error("[virtual-space]", e);
    // Before the view exists, show the error in its place; after, App.start errors go to its status box.
    if (!view) showMessage(root, `Virtual Space couldn't start: ${(e as Error).message}`);
    else view.flash(`Virtual Space couldn't start: ${(e as Error).message}`);
  }
}

main().catch((e) => console.error("[virtual-space]", e));
