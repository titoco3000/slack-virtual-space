export const CSS = `
.vs-rail-button {
  display: flex; flex-direction: column; align-items: center; gap: 2px;
  background: none; border: 0; color: inherit; cursor: pointer;
  font: 700 11px/1.2 Lato, "Helvetica Neue", sans-serif; padding: 6px 0; width: 100%;
}
.vs-rail-button .vs-rail-icon {
  width: 36px; height: 36px; border-radius: 8px; display: grid; place-items: center;
  font-size: 20px; transition: background .1s;
}
.vs-rail-button:hover .vs-rail-icon { background: rgba(255,255,255,.2); }
.vs-rail-button.vs-active .vs-rail-icon { background: rgba(255,255,255,.3); }
.vs-rail-icon > span { display: grid; }
.vs-rail-button .vs-icon-filled, .vs-rail-button.vs-active .vs-icon-outline { display: none; }
.vs-rail-button.vs-active .vs-icon-filled { display: grid; }
html.vs-map-open .p-tab_rail__button--active .p-tab_rail__button__icon { background: transparent !important; }
html.vs-map-open .p-tab_rail__button--active .c-tabs__tab_content { font-weight: 400 !important; }
.vs-hidden-icon > * { visibility: hidden; }
.vs-ghost-icon { position: fixed; z-index: 10000; pointer-events: none; }
.vs-ghost-icon > * { margin: 0 !important; width: 100% !important; height: 100% !important; background: transparent !important; }
.vs-rail-floating {
  position: fixed; left: 12px; bottom: 12px; z-index: 10000; width: 56px;
  background: #4a154b; color: #fff; border-radius: 10px;
}

.vs-view {
  position: fixed; z-index: 9000; overflow: hidden; display: none;
  background: var(--vs-floor);
  font: 14px/1.4 Lato, "Helvetica Neue", sans-serif; color: var(--vs-text);
  --vs-floor: #f5f2ea; --vs-grid: #e6e0d2; --vs-text: #1d1c1d; --vs-panel: #fff;
  --vs-border: rgba(29,28,29,.13); --vs-muted: #616061; --vs-accent: #1264a3;
}
.vs-view.vs-dark {
  --vs-floor: #1f2124; --vs-grid: #2b2e33; --vs-text: #d1d2d3; --vs-panel: #222529;
  --vs-border: rgba(232,232,232,.13); --vs-muted: #ababad; --vs-accent: #1d9bd1;
}
.vs-view.vs-open { display: block; }
/*
 * Slack's sidebar resize handle sits on the seam between the sidebar and primary panels, under
 * our overlays. Both overlays let clicks through a thin strip along that seam (the container
 * ignores the pointer, its contents stop short of the seam) so the handle still works.
 */
.vs-view, .vs-people { pointer-events: none; }
.vs-view > *, .vs-people > * { pointer-events: auto; }

/* Map sidebar over Slack's sidebar panel. Shares the map's theme variables. */
.vs-people {
  position: fixed; z-index: 9000; overflow: hidden; display: none; flex-direction: column;
  background: var(--vs-panel); color: var(--vs-text); box-sizing: border-box; padding-right: 6px;
  font: 15px/1.4 Lato, "Helvetica Neue", sans-serif;
  --vs-panel: #fff; --vs-text: #1d1c1d; --vs-border: rgba(29,28,29,.13); --vs-muted: #616061;
  --vs-hover: rgba(29,28,29,.06);
}
.vs-people.vs-dark {
  --vs-panel: #1a1d21; --vs-text: #d1d2d3; --vs-border: rgba(232,232,232,.13); --vs-muted: #ababad;
  --vs-hover: rgba(232,232,232,.06);
}
.vs-people.vs-open { display: flex; }
.vs-people-header { font-weight: 900; font-size: 18px; padding: 14px 16px 8px; }
.vs-people input {
  margin: 0 16px 8px; padding: 6px 10px; border-radius: 6px; font: inherit; font-size: 14px;
  border: 1px solid var(--vs-border); background: transparent; color: inherit;
}
.vs-people ul { list-style: none; margin: 0; padding: 0 8px 8px; overflow: auto; flex: 1; }
.vs-people li {
  display: flex; align-items: center; gap: 10px; padding: 6px 8px; border-radius: 6px; cursor: pointer;
}
.vs-people li:hover { background: var(--vs-hover); }
.vs-people li.vs-away { opacity: .6; }
.vs-people li.vs-empty { color: var(--vs-muted); cursor: default; }
.vs-person-face {
  position: relative; flex: none; width: 36px; height: 36px; border-radius: 8px;
  background: #888 center/cover;
}
.vs-person-face i {
  position: absolute; right: -3px; bottom: -3px; width: 10px; height: 10px; border-radius: 50%;
  border: 2px solid var(--vs-panel); background: var(--vs-panel); box-shadow: inset 0 0 0 1.5px var(--vs-muted);
}
.vs-person-face i.vs-on { background: #2bac76; box-shadow: none; }
.vs-person-text { display: flex; flex-direction: column; min-width: 0; }
.vs-person-text b, .vs-person-text small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.vs-person-text small { color: var(--vs-muted); font-size: 13px; }
.vs-view canvas.vs-main { display: block; width: calc(100% - 4px); height: 100%; margin-left: 4px; outline: none; }
.vs-view canvas.vs-main.vs-edit { cursor: crosshair; }

.vs-toolbar {
  position: absolute; top: 12px; right: 12px; display: flex; gap: 6px; align-items: center;
}
.vs-btn {
  background: var(--vs-panel); color: var(--vs-text); border: 1px solid var(--vs-border);
  border-radius: 6px; padding: 5px 10px; cursor: pointer; font: inherit; font-weight: 700;
  box-shadow: 0 1px 3px rgba(0,0,0,.08);
}
.vs-btn:hover { border-color: var(--vs-accent); }
.vs-btn.vs-on { background: var(--vs-accent); color: #fff; border-color: var(--vs-accent); }
.vs-btn.vs-danger { color: #e01e5a; }
.vs-status {
  position: absolute; top: 12px; left: 12px; background: var(--vs-panel); border: 1px solid var(--vs-border);
  border-radius: 6px; padding: 5px 10px; max-width: 50%; box-shadow: 0 1px 3px rgba(0,0,0,.08);
}
.vs-status:empty { display: none; }

.vs-editbar {
  position: absolute; top: 52px; right: 12px; width: 260px; display: none;
  background: var(--vs-panel); border: 1px solid var(--vs-border); border-radius: 8px; padding: 10px;
  box-shadow: 0 4px 12px rgba(0,0,0,.12);
}
.vs-editbar.vs-open { display: block; }
.vs-editbar p { margin: 0 0 8px; color: var(--vs-muted); font-size: 13px; }
.vs-editbar input {
  width: 100%; box-sizing: border-box; padding: 6px 8px; border-radius: 6px; font: inherit;
  border: 1px solid var(--vs-border); background: transparent; color: inherit; margin-bottom: 6px;
}
.vs-editbar ul { list-style: none; margin: 0; padding: 0; max-height: 220px; overflow: auto; }
.vs-editbar li { padding: 4px 6px; border-radius: 4px; cursor: pointer; }
.vs-editbar li:hover { background: var(--vs-accent); color: #fff; }
.vs-editbar .vs-row { display: flex; gap: 6px; flex-wrap: wrap; }

.vs-view canvas.vs-minimap {
  position: absolute; right: 12px; bottom: 12px; width: 160px; height: 160px;
  border: 1px solid var(--vs-border); border-radius: 6px; background: var(--vs-panel); cursor: pointer;
}

.vs-huddle {
  position: fixed; left: 50%; bottom: 16px; transform: translateX(-50%); z-index: 10001;
  display: none; align-items: center; gap: 10px; padding: 8px 12px;
  background: #1a1d21; color: #fff; border-radius: 12px; box-shadow: 0 6px 20px rgba(0,0,0,.3);
  font: 13px/1.3 Lato, "Helvetica Neue", sans-serif;
}
.vs-huddle.vs-open { display: flex; }
.vs-huddle .vs-faces { display: flex; gap: 4px; }
.vs-huddle .vs-face {
  width: 28px; height: 28px; border-radius: 6px; background: #555 center/cover; box-sizing: border-box;
}
.vs-huddle .vs-face.vs-speaking { outline: 2px solid #2bac76; }
.vs-huddle button {
  background: #2c2d30; color: #fff; border: 0; border-radius: 8px; padding: 6px 10px; cursor: pointer; font: inherit;
}
.vs-huddle button.vs-on { background: #e01e5a; }
.vs-huddle button.vs-leave { background: #e01e5a; }
`;

export function injectStyles() {
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.append(style);
}
