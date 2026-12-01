/**
 * Adds a "Map" item to Slack's left tab rail (next to Home, DMs, Activity) and places the map
 * view over the area those tabs replace. Slack's DOM is not ours: we look for the rail by a few
 * selectors, keep re-attaching when Slack re-renders, and fall back to a floating button.
 */

const RAIL_SELECTORS = [
  '[data-qa="tab_rail"] [role="tablist"]',
  '.p-tab_rail [role="tablist"]',
  '[role="tablist"][aria-orientation="vertical"]',
  ".p-tab_rail",
];
const ACTIVITY_SELECTORS = ['[data-qa="tab_rail_activity_button"]', '[data-qa*="activity"]'];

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

  constructor(
    private readonly view: HTMLElement,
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
        if (!this.open) return;
        const target = e.target as Node;
        if (this.button.contains(target) || this.view.contains(target)) return;
        const rail = findRail();
        if (rail?.contains(target)) this.setOpen(false);
      },
      true,
    );
    window.addEventListener("resize", () => this.layout());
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
    this.open = open;
    this.button.classList.toggle("vs-active", open);
    this.layout();
    this.view.classList.toggle("vs-open", open);
    this.onToggle(open);
  }

  /** Cover everything right of the rail and below the top bar. */
  layout() {
    const rail = findRail();
    const r = rail?.getBoundingClientRect();
    const left = r && r.width > 0 ? r.right : 0;
    const top = r && r.width > 0 ? r.top : 0;
    Object.assign(this.view.style, {
      left: `${left}px`,
      top: `${top}px`,
      width: `${window.innerWidth - left}px`,
      height: `${window.innerHeight - top}px`,
    });
  }
}
