import type { App } from "../app";

/** Huddle controls, fixed at the bottom of the Slack page while in a map huddle. */
export class HuddleBar {
  readonly el = document.createElement("div");

  constructor(private readonly app: App) {
    this.el.className = "vs-huddle";
    document.body.append(this.el);
    app.onChange(() => this.render());
    this.el.addEventListener("click", (e) => {
      const action = (e.target as HTMLElement).closest<HTMLElement>("[data-action]")?.dataset.action;
      if (action === "mute") app.chime.toggleMute();
      if (action === "leave") void app.leaveHuddle();
    });
  }

  private zoneLabel(): string {
    const z = this.app.zone;
    if (z === "group") return "Nearby huddle";
    const area = this.app.store.areas.find((a) => z === `area:${a.key}` || z === `channel:${a.key}`);
    if (!area) return "Huddle";
    return area.kind === "user" ? `${this.app.areaName(area)}'s area` : this.app.areaName(area);
  }

  render() {
    const s = this.app.chime.state;
    this.el.classList.toggle("vs-open", s !== null);
    if (!s) {
      this.el.innerHTML = "";
      return;
    }
    const faces = [...s.attendees]
      .map((u) => {
        const info = this.app.users.get(u);
        const img = info?.image ? `background-image:url("${info.image.src}")` : "";
        const name = (info?.name ?? u).replace(/"/g, "&quot;");
        return `<div class="vs-face${s.speaking.has(u) ? " vs-speaking" : ""}" style='${img}' title="${name}"></div>`;
      })
      .join("");
    this.el.innerHTML = `
      <span>🎧 ${escapeHtml(this.zoneLabel())}</span>
      <div class="vs-faces">${faces}</div>
      <button data-action="mute" class="${s.muted ? "vs-on" : ""}">${s.muted ? "Unmute" : "Mute"}</button>
      <button data-action="leave" class="vs-leave">Leave</button>`;
  }
}

export const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
