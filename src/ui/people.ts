import type { App } from "../app";
import { zoneOf } from "../huddle/rules";
import { escapeHtml } from "./huddle-bar";
import { isDarkTheme } from "./view";

/**
 * The map's sidebar: people on the map, like Slack's Activity or DMs list. Online first, then by
 * name. Clicking someone walks to them.
 */
export class PeoplePanel {
  private list = document.createElement("ul");
  private filter = document.createElement("input");
  private html = "";
  private open = false;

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
    this.list.addEventListener("click", (e) => {
      const user = (e.target as HTMLElement).closest<HTMLElement>("[data-user]")?.dataset.user;
      if (user) this.onPick(user);
    });
    this.el.replaceChildren(header, this.filter, this.list);
    app.onChange(() => this.render());
    setInterval(() => this.render(), 1000);
  }

  setOpen(open: boolean) {
    this.open = open;
    if (open) this.el.classList.toggle("vs-dark", isDarkTheme());
    this.render();
  }

  private subtitle(user: string): string {
    const pos = this.app.store.positions.get(user);
    const tile = this.app.motions.get(user)?.tile ?? pos?.pos;
    const parts: string[] = [];
    if (tile) {
      const zone = zoneOf(tile, this.app.store.areas);
      const area = zone && this.app.store.areas.find((a) => zone.endsWith(`:${a.key}`));
      if (area) parts.push(area.kind === "user" && area.key === user ? "In their area" : `In ${this.app.areaName(area)}`);
    }
    if (pos?.temp) parts.splice(0, parts.length, "Hasn't opened the map");
    if (pos?.huddle === "busy") parts.push("In a Slack huddle");
    else if (pos?.huddle) parts.push("In a huddle");
    return parts.join(" · ");
  }

  render() {
    if (!this.open) return;
    const q = this.filter.value.trim().toLowerCase();
    const name = (u: string) => this.app.users.get(u)?.name ?? u;
    const people = [...this.app.store.positions.keys()]
      .filter((u) => !q || name(u).toLowerCase().includes(q))
      .sort(
        (a, b) =>
          Number(b === this.app.me) - Number(a === this.app.me) ||
          Number(this.app.isOnline(b)) - Number(this.app.isOnline(a)) ||
          name(a).localeCompare(name(b)),
      );

    const row = (u: string) => {
      const info = this.app.users.get(u);
      const online = this.app.isOnline(u);
      const img = info?.image ? `style="background-image:url('${escapeHtml(info.image.src)}')"` : "";
      const me = u === this.app.me ? " (you)" : "";
      const sub = this.subtitle(u);
      return `<li data-user="${escapeHtml(u)}" class="${online ? "" : "vs-away"}">
        <span class="vs-person-face" ${img}><i class="${online ? "vs-on" : ""}"></i></span>
        <span class="vs-person-text"><b>${escapeHtml(name(u))}${me}</b>${sub ? `<small>${escapeHtml(sub)}</small>` : ""}</span>
      </li>`;
    };
    const html = people.length ? people.map(row).join("") : `<li class="vs-empty">${q ? "No one found" : "No one on the map yet"}</li>`;
    if (html !== this.html) {
      this.html = html;
      this.list.innerHTML = html;
    }
  }
}
