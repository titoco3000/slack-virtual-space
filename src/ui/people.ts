import type { App } from "../app";
import { zoneOf } from "../huddle/rules";
import { escapeHtml } from "./huddle-bar";
import { isDarkTheme } from "./view";

/**
 * The map's sidebar: people on the map, like Slack's Activity or DMs list.
 *
 * - In meetings: one group per meeting (where it is, how many), its people under it.
 * - Online, then Offline, by name; me first.
 * - Clicking someone opens their actions: wave (a 👋 DM), join them (walk there), message (open
 *   the DM in Slack). Clicking again closes them.
 * - Narrowed below 120px (`vs-compact`), it shows faces only and actions as icons.
 */
export class PeoplePanel {
  private list = document.createElement("ul");
  private filter = document.createElement("input");
  private html = "";
  private open = false;
  private selected: string | null = null;
  private note: { user: string; text: string } | null = null;

  /** `el` is the container the Sidebar lays over Slack's sidebar panel. */
  constructor(
    private readonly app: App,
    readonly el: HTMLElement,
    private readonly onPick: (user: string) => void,
  ) {
    const header = document.createElement("div");
    header.className = "vs-people-header";
    header.textContent = "Map";
    this.filter.placeholder = "Find someone";
    this.filter.addEventListener("input", () => this.render());
    // Slack's global shortcuts listen on the document; keep typing here.
    this.filter.addEventListener("keydown", (e) => e.stopPropagation());
    this.list.addEventListener("click", (e) => this.onClick(e));
    this.el.replaceChildren(header, this.filter, this.list);
    app.onChange(() => this.render());
    setInterval(() => this.render(), 1000);
  }

  setOpen(open: boolean) {
    this.open = open;
    if (open) this.el.classList.toggle("vs-dark", isDarkTheme());
    this.render();
  }

  private onClick(e: MouseEvent) {
    const target = e.target as HTMLElement;
    const act = target.closest<HTMLElement>("[data-act]");
    if (act) {
      const user = act.dataset.for!;
      const done = (text: string) => {
        this.note = { user, text };
        this.render();
      };
      const fail = (err: Error) => done(err.message);
      if (act.dataset.act === "wave") void this.app.wave(user).then(() => done("Waved 👋"), fail);
      if (act.dataset.act === "join") this.onPick(user);
      if (act.dataset.act === "message") void this.app.openDmInSlack(user).catch(fail);
      return;
    }
    const user = target.closest<HTMLElement>("[data-user]")?.dataset.user;
    if (!user) return;
    this.selected = this.selected === user || user === this.app.me ? null : user;
    this.note = null;
    this.render();
  }

  private name(u: string) {
    return this.app.users.get(u)?.name ?? u;
  }

  private subtitle(user: string, inMeeting: boolean): string {
    const pos = this.app.store.positions.get(user);
    if (pos?.temp) return "Hasn't opened the map";
    if (inMeeting) return "";
    const tile = this.app.motions.get(user)?.tile ?? pos?.pos;
    if (!tile) return "";
    const zone = zoneOf(tile, this.app.store.areas);
    const area = zone && this.app.store.areas.find((a) => zone.endsWith(`:${a.key}`));
    if (!area) return "";
    return area.kind === "user" && area.key === user ? "At their desk" : `In ${this.app.areaName(area)}`;
  }

  render() {
    if (!this.open) return;
    const q = this.filter.value.trim().toLowerCase();
    const match = (u: string) => !q || this.name(u).toLowerCase().includes(q);
    const byName = (a: string, b: string) =>
      Number(b === this.app.me) - Number(a === this.app.me) || this.name(a).localeCompare(this.name(b));

    const meetings = this.app.meetings().map((m) => ({ ...m, users: m.users.filter(match).sort(byName) })).filter((m) => m.users.length);
    const inMeeting = new Set(meetings.flatMap((m) => m.users));
    const rest = [...this.app.store.positions.keys()].filter((u) => match(u) && !inMeeting.has(u));
    const online = rest.filter((u) => this.app.isOnline(u)).sort(byName);
    const offline = rest.filter((u) => !this.app.isOnline(u)).sort(byName);
    if (this.selected && !inMeeting.has(this.selected) && !rest.includes(this.selected)) this.selected = null;

    const parts: string[] = [];
    const section = (title: string, n: number) =>
      parts.push(`<li class="vs-section"><span>${escapeHtml(title)} · ${n}</span></li>`);
    if (meetings.length) {
      section("In meetings", inMeeting.size);
      for (const m of meetings) {
        parts.push(`<li class="vs-meeting-group" title="${escapeHtml(m.label)}">
          <i></i><span>${escapeHtml(m.label)}</span><small>${m.users.length}</small></li>`);
        for (const u of m.users) parts.push(this.row(u, true));
      }
    }
    if (online.length) {
      section("Online", online.length);
      for (const u of online) parts.push(this.row(u, false));
    }
    if (offline.length) {
      section("Offline", offline.length);
      for (const u of offline) parts.push(this.row(u, false));
    }
    const html = parts.length ? parts.join("") : `<li class="vs-empty">${q ? "No one found" : "No one on the map yet"}</li>`;
    if (html !== this.html) {
      this.html = html;
      this.list.innerHTML = html;
    }
  }

  private row(u: string, inMeeting: boolean): string {
    const info = this.app.users.get(u);
    const online = this.app.isOnline(u);
    const img = info?.image ? `style="background-image:url('${escapeHtml(info.image.src)}')"` : "";
    const me = u === this.app.me;
    const sub = this.subtitle(u, inMeeting);
    const selected = this.selected === u;
    const cls = [online ? "" : "vs-away", inMeeting ? "vs-in-meeting" : "", selected ? "vs-selected" : ""].join(" ");
    let out = `<li data-user="${escapeHtml(u)}" class="${cls}" title="${escapeHtml(this.name(u))}">
      <span class="vs-person-face" ${img}><i class="${online ? "vs-on" : ""}"></i></span>
      <span class="vs-person-text"><b>${escapeHtml(this.name(u))}</b>${sub ? `<small>${escapeHtml(sub)}</small>` : ""}</span>
      ${me ? `<span class="vs-you">you</span>` : ""}
    </li>`;
    if (selected) {
      const btn = (act: string, icon: string, label: string) =>
        `<button data-act="${act}" data-for="${escapeHtml(u)}" title="${label}">${icon}<span>${label}</span></button>`;
      const note = this.note?.user === u ? `<small class="vs-note">${escapeHtml(this.note.text)}</small>` : "";
      out += `<li class="vs-actions">
        ${btn("wave", "👋", "Wave")}
        ${btn("join", "🚶", inMeeting ? "Join" : "Go to")}
        ${btn("message", "💬", "Message")}
        ${note}
      </li>`;
    }
    return out;
  }
}
