/**
 * Adds a "Map" item to Slack's left tab rail (next to Home, DMs, Activity). Like those tabs, the
 * Map fills Slack's two panels: the people list goes over the sidebar panel
 * (`.p-view_contents--sidebar`) and the map over the primary panel (`.p-view_contents--primary`).
 * Slack's DOM is not ours, so we lay our own elements over those panels instead of rendering
 * inside them, follow their size every frame while open, and fall back to covering everything
 * right of the rail. The rail item re-attaches when Slack re-renders, with a floating fallback.
 *
 * The overlay alone would leave Slack on the previous page (its URL, search scope, current tab),
 * so opening the Map also navigates Slack to Activity, a neutral page under the overlay. Going
 * back in history away from it closes the Map. While open, the page title says Map, and the
 * Activity tab shows its outline icon (a copy taken while it was inactive, laid over Slack's
 * filled one, since Slack's own DOM is React's to render).
 */

import { MAP_ICON, MAP_ICON_FILLED } from "./icons";

const RAIL_SELECTORS = [
  '[data-qa="tab_rail"] [role="tablist"]',
  '.p-tab_rail [role="tablist"]',
  '[role="tablist"][aria-orientation="vertical"]',
  ".p-tab_rail",
];
const SIDEBAR_PANEL = ".p-view_contents--sidebar";
const PRIMARY_PANEL = ".p-view_contents--primary";
const ACTIVITY_SELECTORS = ['[data-qa="tab_rail_activity_button"]', '[data-qa*="activity"]'];
/** The people list can shrink to this; below COMPACT it shows faces only. */
const PEOPLE_MIN = 50;
const COMPACT = 120;
const PEOPLE_DEFAULT = 260;
/** Room for the edit tools, which take the place of the list. */
const TOOLS_MIN = 250;
const PEOPLE_WIDTH_KEY = "vs-people-width";
const onActivity = () => /\/activity(\/|$)/.test(location.pathname);
const ICON = ".p-tab_rail__button__icon";
/** The outline icon's markup, kept across reloads for pages that load on Activity. */
const ICON_KEY = "vs-activity-outline-icon";

function findActivityTab(): HTMLElement | null {
  const rail = findRail();
  return ACTIVITY_SELECTORS.map((s) => rail?.querySelector<HTMLElement>(s)).find(Boolean) ?? null;
}

/**
 * "Activity - Acme - Slack" -> "Map - Acme - Slack". Slack's unread markers in front ("* " for
 * unread messages, "! " or "(3) " for mentions) are kept.
 */
export const mapTitle = (slackTitle: string) => {
  const m = /^((?:[*!]|\(\d+\))\s*)?.*?( - .*)$/.exec(slackTitle);
  return m ? `${m[1] ?? ""}Map${m[2]}` : "Map - Slack";
};

function findRail(): HTMLElement | null {
  for (const sel of RAIL_SELECTORS) {
    const el = document.querySelector<HTMLElement>(sel);
    if (el) return el;
  }
  return null;
}

export class Sidebar {
  readonly button: HTMLButtonElement;
  private floating = false;
  private open = false;
  /** People list width chosen by dragging its edge (Slack's own sidebar can't go this narrow). */
  private peopleWidth: number | null = Number(localStorage.getItem(PEOPLE_WIDTH_KEY)) || null;
  private resizer = document.createElement("div");
  /** Our own click on the Activity tab, which must not close the map. */
  private navigating = false;
  /** Slack's latest title, restored when the map closes. */
  private slackTitle = document.title;
  /** The Activity tab's outline icon, copied while the tab was inactive. */
  private outlineIcon: Element | null = null;
  private ghostIcon = document.createElement("div");

  constructor(
    private readonly view: HTMLElement,
    private readonly people: HTMLElement,
    private readonly onToggle: (open: boolean) => void,
  ) {
    this.button = document.createElement("button");
    this.button.className = "vs-rail-button";
    this.button.type = "button";
    this.button.setAttribute("aria-label", "Map");
    this.button.innerHTML = `<span class="vs-rail-icon"><span class="vs-icon-outline">${MAP_ICON}</span><span class="vs-icon-filled">${MAP_ICON_FILLED}</span></span><span>Map</span>`;
    this.button.addEventListener("click", (e) => {
      e.stopPropagation();
      this.setOpen(!this.open);
    });

    this.attach();
    let scheduled = false;
    new MutationObserver(() => {
      if (scheduled || (this.button.isConnected && !this.floating && this.inPlace())) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        this.attach();
      });
    }).observe(document.body, { childList: true, subtree: true });

    // Any other rail item closes the map, like switching between Home and Activity.
    document.addEventListener(
      "click",
      (e) => {
        if (!this.open || this.navigating) return;
        const target = e.target as Node;
        if (this.button.contains(target) || this.view.contains(target) || this.people.contains(target)) return;
        const rail = findRail();
        if (rail?.contains(target)) this.setOpen(false);
      },
      true,
    );
    window.addEventListener("resize", () => this.layout());

    // Our own edge for the people list: it overlays Slack's sidebar handle and goes narrower.
    this.resizer.className = "vs-people-resizer";
    this.resizer.title = "Drag to resize";
    document.body.append(this.resizer);
    this.resizer.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const left = this.people.getBoundingClientRect().left;
      const move = (ev: PointerEvent) => {
        this.peopleWidth = ev.clientX - left;
        this.layout();
      };
      const up = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        document.documentElement.classList.remove("vs-resizing");
        if (this.peopleWidth) localStorage.setItem(PEOPLE_WIDTH_KEY, String(Math.round(this.peopleWidth)));
      };
      document.documentElement.classList.add("vs-resizing");
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
    });

    // Copy the outline icon just before Slack makes Activity current: a click on the tab (capture
    // runs before Slack's handler) or going back/forward (before Slack re-renders).
    document.addEventListener(
      "click",
      (e) => {
        if (findActivityTab()?.contains(e.target as Node)) this.copyOutlineIcon();
      },
      true,
    );
    window.addEventListener("popstate", () => this.copyOutlineIcon(), true);

    this.ghostIcon.className = "vs-ghost-icon";
    document.body.append(this.ghostIcon);
    // Slack sets the title on every navigation and unread change; keep ours on top while open.
    new MutationObserver(() => {
      if (!this.open || document.title === mapTitle(this.slackTitle)) return;
      this.slackTitle = document.title;
      document.title = mapTitle(this.slackTitle);
    }).observe(document.head, { childList: true, subtree: true, characterData: true });
    window.addEventListener("popstate", () => {
      if (this.open && !onActivity()) this.setOpen(false);
    });
  }

  /** Have Slack navigate to Activity through its own tab, so its router state matches. */
  private goToActivity() {
    if (onActivity()) return;
    const tab = findActivityTab();
    if (!tab) return console.warn("[virtual-space] Activity tab not found; Slack stays on the previous page");
    this.navigating = true;
    try {
      tab.click();
    } finally {
      this.navigating = false;
    }
  }

  /** Rail item holding the Activity tab; the Map item sits right before it. */
  private anchor: Element | null = null;

  /** Slack re-inserts its own tabs when it re-renders the rail, which can move ours. */
  private inPlace() {
    return !this.anchor || (this.anchor.isConnected && this.button.nextElementSibling === this.anchor);
  }

  private attach() {
    const rail = findRail();
    if (!rail) {
      if (!this.button.isConnected) {
        this.floating = true;
        this.button.classList.add("vs-rail-floating");
        document.body.append(this.button);
      }
      return;
    }
    if (this.floating) {
      this.floating = false;
      this.button.classList.remove("vs-rail-floating");
    }
    this.copyOutlineIcon();
    const activity = findActivityTab();
    // Insert before the Activity tab's top-level child of the rail, else at the end.
    let anchor = activity as Element | null;
    while (anchor && anchor.parentElement !== rail) anchor = anchor.parentElement;
    this.anchor = anchor;
    if (anchor) anchor.before(this.button);
    else rail.append(this.button);
    this.layout();
  }

  /**
   * Copy the Activity icon while the tab is inactive, i.e. drawn as an outline. Without one yet
   * (the page loaded on Activity), use the copy saved by an earlier visit.
   */
  private copyOutlineIcon() {
    // Slack marks the current tab with this class; the URL may already be ahead of the DOM.
    const found = findActivityTab()?.querySelector(ICON);
    const icon = found?.closest(".p-tab_rail__button--active") ? null : found;
    if (icon) {
      if (this.outlineIcon?.isEqualNode(icon)) return;
      this.outlineIcon = icon.cloneNode(true) as Element;
      this.outlineIcon.classList.remove("vs-hidden-icon");
      localStorage.setItem(ICON_KEY, this.outlineIcon.outerHTML);
    } else if (!this.outlineIcon) {
      const saved = localStorage.getItem(ICON_KEY);
      if (!saved) return;
      const t = document.createElement("template");
      t.innerHTML = saved;
      this.outlineIcon = t.content.firstElementChild;
    }
  }

  setOpen(open: boolean) {
    if (open) {
      this.copyOutlineIcon();
      this.slackTitle = document.title;
      this.goToActivity();
    }
    this.open = open;
    document.title = open ? mapTitle(this.slackTitle) : this.slackTitle;
    this.button.classList.toggle("vs-active", open);
    this.layout();
    this.view.classList.toggle("vs-open", open);
    this.people.classList.toggle("vs-open", open);
    this.resizer.classList.toggle("vs-open", open);
    // Slack still marks its last tab (Home, DMs…) as current; hide that while the map is open.
    document.documentElement.classList.toggle("vs-map-open", open);
    this.onToggle(open);
    requestAnimationFrame(this.follow);
  }

  /** Panels move when the sidebar is resized or a thread opens; track them while open. */
  private follow = () => {
    this.placeGhostIcon();
    if (!this.open) return;
    this.layout();
    requestAnimationFrame(this.follow);
  };

  /** Lay the outline copy over the Activity tab's icon while the map is open. */
  private placeGhostIcon() {
    const icon = findActivityTab()?.querySelector<HTMLElement>(ICON);
    const r = icon?.getBoundingClientRect();
    if (!this.open || !icon || !r || r.width === 0 || !this.outlineIcon) {
      this.ghostIcon.style.display = "none";
      icon?.classList.remove("vs-hidden-icon");
      return;
    }
    if (this.ghostIcon.firstChild !== this.outlineIcon) this.ghostIcon.replaceChildren(this.outlineIcon);
    icon.classList.add("vs-hidden-icon");
    Object.assign(this.ghostIcon.style, {
      display: "",
      left: `${r.left}px`,
      top: `${r.top}px`,
      width: `${r.width}px`,
      height: `${r.height}px`,
      color: getComputedStyle(icon).color,
    });
  }

  layout() {
    const visible = (el: Element | null) => {
      const r = el?.getBoundingClientRect();
      return r && r.width > 0 && r.height > 0 ? r : null;
    };
    const sidebarEl = document.querySelector(SIDEBAR_PANEL);
    const primaryEl = document.querySelector(PRIMARY_PANEL);
    const sidebar = visible(sidebarEl);
    const primary = visible(primaryEl);

    let map: { left: number; top: number; width: number; height: number };
    if (primary) {
      map = primary;
    } else {
      // No primary panel (e.g. a full-width view): everything right of the sidebar or rail.
      const rail = visible(findRail());
      const left = sidebar?.right ?? rail?.right ?? 0;
      const top = sidebar?.top ?? rail?.top ?? 0;
      map = { left, top, width: window.innerWidth - left, height: (sidebar?.bottom ?? window.innerHeight) - top };
    }
    // The people list takes its own width from the left edge; the map fills the rest, keeping
    // Slack's gap between the panels. Some pages, such as Activity, have no sidebar panel.
    const { top, height } = sidebar ?? map;
    const start = sidebar?.left ?? map.left;
    const gap = sidebar ? Math.max(0, map.left - sidebar.right) : 1;
    const right = map.left + map.width;
    const min = this.people.classList.contains("vs-tools-open") ? TOOLS_MIN : PEOPLE_MIN;
    const width = Math.round(Math.min(Math.max(this.peopleWidth ?? sidebar?.width ?? PEOPLE_DEFAULT, min), (right - start) / 2));
    const left = start + width + gap;
    map = { left, top: map.top, width: right - left, height: map.height };
    place(this.people, { left: start, top, width, height }, sidebarEl ?? primaryEl);
    this.people.classList.toggle("vs-compact", width < COMPACT);
    Object.assign(this.resizer.style, {
      left: `${start + width - 3}px`,
      top: `${top}px`,
      width: `${gap + 6}px`,
      height: `${height}px`,
    });
    place(this.view, map, primaryEl);
  }
}

/** Put `el` exactly over `r`, with the panel's own rounded corners. */
function place(el: HTMLElement, r: { left: number; top: number; width: number; height: number }, panel: Element | null) {
  Object.assign(el.style, {
    left: `${r.left}px`,
    top: `${r.top}px`,
    width: `${r.width}px`,
    height: `${r.height}px`,
    borderRadius: panel ? getComputedStyle(panel).borderRadius : "",
  });
}
