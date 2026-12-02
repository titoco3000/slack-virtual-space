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
 * back in history away from it closes the Map.
 */

const RAIL_SELECTORS = [
  '[data-qa="tab_rail"] [role="tablist"]',
  '.p-tab_rail [role="tablist"]',
  '[role="tablist"][aria-orientation="vertical"]',
  ".p-tab_rail",
];
const SIDEBAR_PANEL = ".p-view_contents--sidebar";
const PRIMARY_PANEL = ".p-view_contents--primary";
const ACTIVITY_SELECTORS = ['[data-qa="tab_rail_activity_button"]', '[data-qa*="activity"]'];
const onActivity = () => /\/activity(\/|$)/.test(location.pathname);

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
  /** Our own click on the Activity tab, which must not close the map. */
  private navigating = false;

  constructor(
    private readonly view: HTMLElement,
    private readonly people: HTMLElement,
    private readonly onToggle: (open: boolean) => void,
  ) {
    this.button = document.createElement("button");
    this.button.className = "vs-rail-button";
    this.button.type = "button";
    this.button.setAttribute("aria-label", "Map");
    this.button.innerHTML = `<span class="vs-rail-icon">🗺️</span><span>Map</span>`;
    this.button.addEventListener("click", (e) => {
      e.stopPropagation();
      this.setOpen(!this.open);
    });

    this.attach();
    let scheduled = false;
    new MutationObserver(() => {
      if (scheduled || (this.button.isConnected && !this.floating)) return;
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
    window.addEventListener("popstate", () => {
      if (this.open && !onActivity()) this.setOpen(false);
    });
  }

  /** Have Slack navigate to Activity through its own tab, so its router state matches. */
  private goToActivity() {
    if (onActivity()) return;
    const rail = findRail();
    const tab = ACTIVITY_SELECTORS.map((s) => rail?.querySelector<HTMLElement>(s)).find(Boolean);
    if (!tab) return console.warn("[virtual-space] Activity tab not found; Slack stays on the previous page");
    this.navigating = true;
    try {
      tab.click();
    } finally {
      this.navigating = false;
    }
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
    const activity = ACTIVITY_SELECTORS.map((s) => rail.querySelector(s)).find(Boolean);
    // Insert after the Activity tab's top-level child of the rail, else at the end.
    let anchor = activity as Element | null;
    while (anchor && anchor.parentElement !== rail) anchor = anchor.parentElement;
    if (anchor) anchor.after(this.button);
    else rail.append(this.button);
    this.layout();
  }

  setOpen(open: boolean) {
    if (open) this.goToActivity();
    this.open = open;
    this.button.classList.toggle("vs-active", open);
    this.layout();
    this.view.classList.toggle("vs-open", open);
    this.people.classList.toggle("vs-open", open);
    // Slack still marks its last tab (Home, DMs…) as current; hide that while the map is open.
    document.documentElement.classList.toggle("vs-map-open", open);
    this.onToggle(open);
    if (open) requestAnimationFrame(this.follow);
  }

  /** Panels move when the sidebar is resized or a thread opens; track them while open. */
  private follow = () => {
    if (!this.open) return;
    this.layout();
    requestAnimationFrame(this.follow);
  };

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
    place(this.view, map, primaryEl);
    this.people.style.display = sidebar ? "" : "none";
    if (sidebar) place(this.people, sidebar, sidebarEl);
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
