import type { App } from "../app";
import type { SlackChannel } from "../slack/api";
import { escapeHtml } from "./huddle-bar";
import type { MapView } from "./view";

/** Side panel shown in edit mode: hints, channel picker, selected area actions. */
export class EditPanel {
  readonly el = document.createElement("div");
  private results: SlackChannel[] = [];
  private picking = false;
  private searchSeq = 0;

  constructor(
    private readonly app: App,
    private readonly view: MapView,
  ) {
    this.el.className = "vs-editbar";
    this.el.addEventListener("click", (e) => this.onClick(e));
    this.el.addEventListener("input", (e) => {
      const input = e.target as HTMLInputElement;
      if (input.name === "q") void this.search(input.value);
    });
    // Keep typing in the picker away from Slack's shortcuts and our movement keys.
    this.el.addEventListener("keydown", (e) => e.stopPropagation());
  }

  private async search(q: string) {
    const seq = ++this.searchSeq;
    const results = q.trim() ? await this.app.api.searchChannels(q.trim()).catch(() => []) : [];
    if (seq !== this.searchSeq) return;
    this.results = results.filter((c) => !c.name.startsWith("vs-huddle-") && c.id !== this.app.stateChannel).slice(0, 12);
    this.renderResults();
  }

  private onClick(e: MouseEvent) {
    const t = (e.target as HTMLElement).closest<HTMLElement>("[data-action]");
    if (!t) return;
    const action = t.dataset.action;
    if (action === "add") {
      this.picking = true;
      this.results = [];
      this.render();
      this.el.querySelector<HTMLInputElement>("input[name=q]")?.focus();
    } else if (action === "cancel") {
      this.picking = false;
      this.view.placing = null;
      this.render();
    } else if (action === "pick") {
      const ch = this.results.find((c) => c.id === t.dataset.id);
      if (!ch) return;
      if (this.app.store.areas.some((a) => a.key === ch.id)) {
        this.view.flash(`#${ch.name} already has an area`);
        return;
      }
      this.picking = false;
      this.view.placing = { channel: ch.id, name: ch.name };
      this.render();
    } else if (action === "delete" && this.view.selected) {
      const key = this.view.selected;
      this.view.selected = null;
      void this.app.saveChannelArea(key, null).catch((err: Error) => this.view.flash(err.message));
      this.render();
    } else if (action === "done") {
      this.view.setEditing(false);
    }
  }

  render() {
    this.el.classList.toggle("vs-open", this.view.editing);
    if (!this.view.editing) return;

    if (this.picking) {
      this.el.innerHTML = `
        <p>Pick a channel for the new area.</p>
        <input name="q" placeholder="Search channels" autocomplete="off">
        <ul></ul>
        <div class="vs-row"><button class="vs-btn" data-action="cancel">Cancel</button></div>`;
      return;
    }
    if (this.view.placing) {
      this.el.innerHTML = `
        <p>Drag on the map to draw the area for <b>#${escapeHtml(this.view.placing.name)}</b>.</p>
        <div class="vs-row"><button class="vs-btn" data-action="cancel">Cancel</button></div>`;
      return;
    }
    const sel = this.app.store.areas.find((a) => a.key === this.view.selected);
    const selected =
      sel?.kind === "channel"
        ? `<p><b>${escapeHtml(this.app.areaName(sel))}</b> ${sel.rect.w}×${sel.rect.h}. Drag to move, drag the corner to resize.</p>
           <div class="vs-row" style="margin-bottom:8px"><button class="vs-btn vs-danger" data-action="delete">Delete area</button></div>`
        : "";
    this.el.innerHTML = `
      ${selected}
      <p>Drag your area to move it. Click a channel area to edit it.</p>
      <div class="vs-row">
        <button class="vs-btn" data-action="add">Add channel area</button>
        <button class="vs-btn" data-action="done">Done</button>
      </div>`;
  }

  private renderResults() {
    const ul = this.el.querySelector("ul");
    if (!ul) return;
    ul.innerHTML = this.results
      .map((c) => `<li data-action="pick" data-id="${escapeHtml(c.id)}">${c.is_private ? "🔒" : "#"} ${escapeHtml(c.name)}</li>`)
      .join("");
  }
}
