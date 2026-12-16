import type { App } from "../app";
import type { SlackChannel } from "../slack/api";
import { escapeHtml } from "./huddle-bar";
import { MAP_ICONS } from "./icons";
import { iconButton, setOn } from "./map-bar";
import type { MapView } from "./view";

/** What dragging on the map does in edit mode. */
export type Tool = "move" | "floors" | "walls" | "furniture" | "erase" | "area";

const TOOLS: [Tool, string, string][] = [
  ["move", "Move", "Move the map and its areas"],
  ["floors", "Floors", "Paint floors"],
  ["walls", "Walls", "Build walls"],
  ["furniture", "Furniture", "Place furniture"],
  ["erase", "Erase", "Erase furniture, walls and floors"],
  ["area", "New area", "Add an area for a channel"],
];
/** Tools that work on tiles, which the basic view doesn't show. */
export const usesTiles = (tool: Tool) => tool !== "move" && tool !== "area";

/** Top of the edit tab: the tools, a hint, the channel picker and the selected area's actions. */
export class EditPanel {
  readonly el = document.createElement("div");
  private tools = new Map<Tool, HTMLButtonElement>();
  private body = document.createElement("div");
  private results: SlackChannel[] = [];
  private searchSeq = 0;

  constructor(
    private readonly app: App,
    private readonly view: MapView,
  ) {
    this.el.className = "vs-editbar";
    const tools = document.createElement("div");
    tools.className = "vs-cards";
    for (const [tool, label, hint] of TOOLS) {
      const b = iconButton("vs-card", MAP_ICONS[tool], label, hint, () => view.setTool(tool));
      this.tools.set(tool, b);
      tools.append(b);
    }
    this.el.append(tools, this.body);
    this.body.addEventListener("click", (e) => this.onClick(e));
    this.body.addEventListener("input", (e) => {
      const input = e.target as HTMLInputElement;
      if (input.name === "q") void this.search(input.value);
    });
    // Keep typing in the picker away from Slack's shortcuts and our movement keys.
    this.body.addEventListener("keydown", (e) => {
      if (e.key === "Escape") view.setTool("move");
      e.stopPropagation();
    });
  }

  private async search(q: string) {
    const seq = ++this.searchSeq;
    const results = q.trim() ? await this.app.api.searchChannels(q.trim()).catch(() => []) : [];
    if (seq !== this.searchSeq) return;
    this.results = results.filter((c) => c.id !== this.app.stateChannel).slice(0, 12);
    this.renderResults();
  }

  private onClick(e: MouseEvent) {
    const t = (e.target as HTMLElement).closest<HTMLElement>("[data-action]");
    if (!t) return;
    const action = t.dataset.action;
    if (action === "cancel") {
      this.view.setTool("move");
    } else if (action === "pixelated") {
      this.view.setMode("pixelated");
    } else if (action === "pick") {
      const ch = this.results.find((c) => c.id === t.dataset.id);
      if (!ch) return;
      if (this.app.store.areas.some((a) => a.key === ch.id)) {
        this.view.flash(`#${ch.name} already has an area`);
        return;
      }
      this.view.placing = { channel: ch.id, name: ch.name };
      this.render();
    } else if (action === "delete" && this.view.selected) {
      const key = this.view.selected;
      this.view.selected = null;
      void this.app.saveArea(key, null).catch((err: Error) => this.view.flash(err.message));
      this.render();
    }
  }

  render() {
    const { tool, editing, placing } = this.view;
    this.el.classList.toggle("vs-open", editing);
    if (!editing) return;
    const basic = this.view.mode === "basic";
    for (const [t, b] of this.tools) {
      setOn(b, t === tool);
      b.disabled = basic && usesTiles(t);
    }

    const cancel = `<div class="vs-row"><button class="vs-btn" data-action="cancel">${MAP_ICONS.cancel}Cancel</button></div>`;
    const pan = "Hold Space to drag the map.";
    if (tool === "area" && !placing) {
      this.results = [];
      this.body.innerHTML = `
        <p>Pick a channel for the new area.</p>
        <input name="q" placeholder="Search channels" autocomplete="off">
        <ul></ul>
        ${cancel}`;
      this.body.querySelector("input")!.focus();
    } else if (placing) {
      this.body.innerHTML = `<p>Drag on the map to draw the area for <b>#${escapeHtml(placing.name)}</b>. ${pan}</p>${cancel}`;
    } else if (tool === "erase") {
      this.body.innerHTML = `<p>Click or drag on the map to erase. ${pan}</p>`;
    } else if (tool !== "move") {
      this.body.innerHTML = `<p>${this.view.painting ? `Click or drag on the map to paint. ${pan}` : "Pick a tile to paint with."}</p>`;
    } else {
      this.body.innerHTML = this.selectedArea() + (basic
        ? `<p>The basic view doesn't show tiles. To paint them, change the view.</p>
           <div class="vs-row"><button class="vs-btn" data-action="pixelated">${MAP_ICONS.pixelated}Pixelated view</button></div>`
        : "");
    }
  }

  private selectedArea(): string {
    const sel = this.app.store.areas.find((a) => a.key === this.view.selected);
    if (!sel) return "<p>Drag to move the map. Click an area to select it, yours or a channel's.</p>";
    const name = `<b>${escapeHtml(this.app.areaName(sel))}</b> ${sel.rect.w}×${sel.rect.h}.`;
    if (sel.kind !== "channel") return `<p>${name} Drag it to move it.</p>`;
    return `<p>${name} Drag it to move it, or its corner to resize it.</p>
      <div class="vs-row"><button class="vs-btn vs-danger" data-action="delete">${MAP_ICONS.trash}Delete area</button></div>`;
  }

  private renderResults() {
    const ul = this.body.querySelector("ul");
    if (!ul) return;
    ul.innerHTML = this.results
      .map((c) => `<li data-action="pick" data-id="${escapeHtml(c.id)}">${c.is_private ? "🔒" : "#"} ${escapeHtml(c.name)}</li>`)
      .join("");
  }
}
