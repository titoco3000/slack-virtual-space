import { MAP_ICONS } from "./icons";
import type { MapView } from "./view";

/** What the sidebar shows under the bar. */
export type Tab = "people" | "edit" | "avatar" | "view";

const TABS: [Tab, string, string][] = [
  ["people", "People", "People on the map"],
  ["edit", "Edit", "Edit the map"],
  ["avatar", "Avatar", "Choose your avatar"],
  ["view", "View", "How the map looks"],
];

/** Top of the sidebar: zoom buttons and the tabs. */
export class MapBar {
  readonly el = document.createElement("div");
  private tabs = new Map<Tab, HTMLButtonElement>();

  constructor(private readonly view: MapView) {
    this.el.className = "vs-mapbar";
    const title = document.createElement("div");
    title.className = "vs-people-header";
    title.textContent = "Map";
    const zoom = document.createElement("div");
    zoom.className = "vs-zoom";
    zoom.append(
      iconButton("vs-icon", MAP_ICONS.zoomOut, "", "Zoom out", () => view.zoomBy(1 / 1.25)),
      iconButton("vs-icon", MAP_ICONS.zoomIn, "", "Zoom in", () => view.zoomBy(1.25)),
      iconButton("vs-icon", MAP_ICONS.center, "", "Center on me", () => view.recenter()),
    );
    const tabs = document.createElement("div");
    tabs.className = "vs-tabs";
    for (const [tab, label, hint] of TABS) {
      const b = iconButton("vs-tab", MAP_ICONS[tab], label, hint, () => view.show(tab));
      this.tabs.set(tab, b);
      tabs.append(b);
    }
    this.el.append(title, zoom, tabs);
  }

  render() {
    for (const [tab, b] of this.tabs) setOn(b, tab === this.view.tab);
  }
}

/** A button with an icon, and a label unless it is empty. */
export function iconButton(className: string, icon: string, label: string, title: string, onClick: () => void) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = className;
  b.title = title;
  b.setAttribute("aria-label", title);
  b.innerHTML = icon;
  if (label) {
    const span = document.createElement("span");
    span.textContent = label;
    b.append(span);
  }
  b.addEventListener("click", onClick);
  return b;
}

/** Marks a button as the chosen one. */
export function setOn(b: HTMLElement, on: boolean) {
  b.classList.toggle("vs-on", on);
  b.setAttribute("aria-pressed", String(on));
}
