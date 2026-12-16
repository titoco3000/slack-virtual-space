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
.vs-ghost-icon { position: fixed; z-index: 500; pointer-events: none; }
/*
 * Our panels sit over Slack's panels (z-index 500) but under Slack's own popups: hover cards,
 * menus and modals, which Slack renders in portals at the end of <body>.
 */
html.vs-map-open .ReactModalPortal > *, html.vs-map-open .c-popover { z-index: 9500 !important; }
/* Slack's edge for its hidden sidebar is above our panels (z-index 998). Keep the thread panel's and the Slackbot dock's. */
html.vs-map-open .p-resizer:not([class*="secondary"], [class*="floating"]) { display: none !important; }
.vs-ghost-icon > * { margin: 0 !important; width: 100% !important; height: 100% !important; background: transparent !important; }
.vs-rail-floating {
  position: fixed; left: 12px; bottom: 12px; z-index: 10000; width: 56px;
  background: #4a154b; color: #fff; border-radius: 10px;
}

.vs-view {
  position: fixed; z-index: 500; overflow: hidden; display: none;
  background: var(--vs-floor);
  font: 14px/1.4 Lato, "Helvetica Neue", sans-serif; color: var(--vs-text);
  --vs-floor: #f5f2ea; --vs-grid: #e6e0d2; --vs-blocked: #cfc8b8; --vs-text: #1d1c1d; --vs-panel: #fff;
  --vs-border: rgba(29,28,29,.13); --vs-muted: #616061; --vs-accent: #1264a3;
}
.vs-view.vs-dark {
  --vs-floor: #1f2124; --vs-grid: #2b2e33; --vs-blocked: #3d4149; --vs-text: #d1d2d3; --vs-panel: #222529;
  --vs-border: rgba(232,232,232,.13); --vs-muted: #ababad; --vs-accent: #1d9bd1;
}
.vs-view.vs-open { display: block; }
/* Our edge between the people list and the map: drag to resize (down to 50px). */
.vs-people-resizer { position: fixed; z-index: 501; display: none; cursor: col-resize; }
.vs-people-resizer.vs-open { display: block; }
html.vs-resizing, html.vs-resizing * { cursor: col-resize !important; user-select: none !important; }

/* Map sidebar over Slack's sidebar panel. Shares the map's theme variables. */
.vs-people {
  position: fixed; z-index: 500; overflow: hidden; display: none; flex-direction: column;
  background: var(--vs-panel); color: var(--vs-text); box-sizing: border-box;
  font: 15px/1.4 Lato, "Helvetica Neue", sans-serif;
  --vs-panel: #fff; --vs-text: #1d1c1d; --vs-border: rgba(29,28,29,.13); --vs-muted: #616061; --vs-accent: #1264a3;
  --vs-hover: rgba(29,28,29,.06);
}
.vs-people.vs-dark {
  --vs-panel: #1a1d21; --vs-text: #d1d2d3; --vs-border: rgba(232,232,232,.13); --vs-muted: #ababad; --vs-accent: #1d9bd1;
  --vs-hover: rgba(232,232,232,.06);
}
.vs-people.vs-open { display: flex; }
.vs-people-header { font-weight: 900; font-size: 18px; padding: 14px 16px 8px; }
/* Top of the sidebar: zoom buttons and tabs. */
.vs-mapbar { flex: none; display: flex; flex-wrap: wrap; align-items: center; border-bottom: 1px solid var(--vs-border); margin-bottom: 10px; }
.vs-mapbar .vs-people-header { flex: 1; padding: 10px 16px; }
.vs-mapbar svg, .vs-btn svg, .vs-card svg { display: block; flex: none; }
.vs-zoom { display: flex; gap: 2px; padding-right: 10px; }
.vs-people .vs-icon, .vs-tab {
  display: grid; place-items: center; border: 0; background: none; color: var(--vs-muted); cursor: pointer; font: inherit;
}
.vs-people .vs-icon { width: 30px; height: 30px; padding: 0; border-radius: 6px; }
.vs-people .vs-icon:hover, .vs-tab:hover { background: var(--vs-hover); color: var(--vs-text); }
.vs-tabs { display: flex; width: 100%; padding: 0 8px; box-sizing: border-box; }
.vs-tab {
  flex: 1; min-width: 0; gap: 3px; padding: 6px 0; font-size: 12px; border-radius: 6px 6px 0 0; border-bottom: 2px solid transparent;
}
.vs-tab.vs-on { color: var(--vs-accent); border-bottom-color: var(--vs-accent); font-weight: 700; }
.vs-people button:focus-visible { outline: 2px solid var(--vs-accent); outline-offset: -2px; }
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
.vs-person-text { flex: 1; }
.vs-people .vs-you { color: var(--vs-muted); font-size: 13px; }
.vs-people li.vs-selected { background: var(--vs-hover); }
.vs-people li.vs-section {
  cursor: default; padding: 12px 8px 4px; font-size: 12px; font-weight: 700; letter-spacing: .02em;
  text-transform: uppercase; color: var(--vs-muted);
}
.vs-people li.vs-section:hover, .vs-people li.vs-actions:hover { background: none; }
.vs-people li.vs-meeting-group { cursor: default; font-weight: 700; gap: 8px; }
.vs-people li.vs-meeting-group:hover { background: none; }
.vs-people li.vs-meeting-group i { flex: none; width: 8px; height: 8px; border-radius: 50%; background: #2bac76; margin: 0 6px 0 4px; }
.vs-people li.vs-meeting-group span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.vs-people li.vs-meeting-group small { color: var(--vs-muted); font-weight: 400; }
.vs-people li.vs-in-meeting { padding-left: 24px; }
.vs-people li.vs-actions { cursor: default; flex-wrap: wrap; gap: 6px; padding: 2px 8px 8px 16px; }
.vs-people li.vs-in-meeting + li.vs-actions { padding-left: 32px; }
.vs-people .vs-actions button {
  display: inline-flex; align-items: center; gap: 4px; padding: 3px 7px; cursor: pointer; font: inherit; font-size: 12px;
  color: inherit; background: transparent; border: 1px solid var(--vs-border); border-radius: 6px;
}
.vs-people .vs-actions button:hover { background: var(--vs-hover); }
.vs-people .vs-note { width: 100%; color: var(--vs-muted); font-size: 12px; }

/* Narrow people list: faces only, actions as icons under the face. */
.vs-people.vs-compact .vs-people-header, .vs-people.vs-compact input, .vs-people.vs-compact .vs-person-text,
.vs-people.vs-compact .vs-you, .vs-people.vs-compact li.vs-section, .vs-people.vs-compact .vs-meeting-group span,
.vs-people.vs-compact .vs-actions button span, .vs-people.vs-compact .vs-note { display: none; }
.vs-people.vs-compact .vs-zoom, .vs-people.vs-compact .vs-tabs { flex-flow: row wrap; justify-content: center; width: 100%; padding: 4px 0; }
.vs-people.vs-compact .vs-zoom { order: 1; }
.vs-people.vs-compact .vs-tab { flex: none; width: 34px; height: 34px; padding: 0; border-radius: 6px; }
.vs-people.vs-compact .vs-tab span { display: none; }
.vs-people.vs-compact ul { padding: 8px 0; }
.vs-people.vs-compact li { justify-content: center; padding: 4px 0; }
.vs-people.vs-compact li.vs-in-meeting { padding-left: 0; }
.vs-people.vs-compact li.vs-meeting-group { padding: 8px 0 2px; }
.vs-people.vs-compact li.vs-meeting-group small { display: none; }
.vs-people.vs-compact li.vs-meeting-group i { margin: 0; }
.vs-people.vs-compact li.vs-actions, .vs-people.vs-compact li.vs-in-meeting + li.vs-actions {
  flex-direction: column; align-items: center; padding: 0 0 6px;
}
.vs-people.vs-compact .vs-actions button { padding: 2px 6px; }
.vs-view canvas.vs-main { display: block; width: 100%; height: 100%; outline: none; }

.vs-btn {
  display: inline-flex; align-items: center; gap: 6px;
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

/* Edit, Avatar and View tabs, in place of the people list. */
.vs-tools { display: none; flex: 1; min-height: 0; overflow: auto; padding: 4px 16px 14px; }
.vs-people.vs-tools-open > :not(.vs-mapbar) { display: none; }
.vs-people.vs-tools-open > .vs-tools { display: block; }
.vs-tools h3 { margin: 0 0 8px; font-size: 15px; font-weight: 900; }
.vs-cards { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; margin-bottom: 12px; }
.vs-card {
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 5px; min-height: 58px; padding: 6px 2px;
  background: transparent; color: inherit; border: 1px solid var(--vs-border); border-radius: 8px; cursor: pointer;
  font: inherit; font-size: 12px; line-height: 1.2;
}
.vs-card:hover { background: var(--vs-hover); border-color: var(--vs-accent); }
.vs-card.vs-on { background: var(--vs-accent); border-color: var(--vs-accent); color: #fff; }
.vs-card:disabled { opacity: .4; cursor: default; background: none; border-color: var(--vs-border); }
.vs-editbar, .vs-palette { display: none; }
.vs-editbar.vs-open, .vs-palette.vs-open { display: block; }
.vs-editbar p { margin: 0 0 8px; color: var(--vs-muted); font-size: 13px; }
.vs-people .vs-editbar input {
  width: 100%; margin: 0; box-sizing: border-box; padding: 6px 8px; border-radius: 6px; font: inherit;
  border: 1px solid var(--vs-border); background: transparent; color: inherit; margin-bottom: 6px;
}
.vs-people .vs-editbar ul { list-style: none; margin: 0; padding: 0; max-height: 220px; overflow: auto; }
.vs-editbar li { padding: 4px 6px; border-radius: 4px; cursor: pointer; }
.vs-editbar li:hover { background: var(--vs-accent); color: #fff; }
.vs-editbar .vs-row { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 8px; }
.vs-palette p { margin: 0 0 6px; color: var(--vs-muted); font-size: 13px; }
.vs-palette .vs-row { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 8px; }
.vs-swatches { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 10px; }
.vs-swatch {
  width: 46px; height: 46px; padding: 0; display: grid; place-items: center; cursor: pointer;
  background: transparent; border: 1px solid var(--vs-border); border-radius: 6px;
}
.vs-swatch canvas { image-rendering: pixelated; }
.vs-swatch:hover { border-color: var(--vs-accent); }
.vs-swatch.vs-on { border-color: var(--vs-accent); box-shadow: 0 0 0 2px var(--vs-accent); }

.vs-view canvas.vs-minimap {
  position: absolute; right: 12px; bottom: 12px; width: 160px; height: 160px;
  border: 1px solid var(--vs-border); border-radius: 6px; background: var(--vs-panel); cursor: pointer;
}

/*
 * Meeting dock: layout and sizes after soworker / omoffice, colors from Slack's dark theme
 * (its huddle window is dark in both themes).
 */
.vs-meeting {
  --m-bg: #1a1d21; --m-surface: #222529; --m-muted: #2c2d30; --m-hover: #35373b;
  --m-line: rgba(232,232,232,.13); --m-ink: #f8f8f8; --m-ink-muted: #ababad;
  --m-brand: #1d9bd1; --m-on-brand: #fff; --m-danger: #e01e5a; --m-speaking: #2bac76;
  --m-radius: 8px;
  position: fixed; z-index: 10001; display: none; flex-direction: column; box-sizing: border-box; overflow: hidden;
  background: var(--m-surface); color: var(--m-ink); border-radius: var(--m-radius); user-select: none;
  box-shadow: 0 2px 6px rgba(0,0,0,.25), 0 8px 24px rgba(0,0,0,.3);
  font: 14px/1.3 Lato, "Helvetica Neue", sans-serif;
}
.vs-meeting.vs-on-map { position: absolute; z-index: 20; }
.vs-meeting.vs-open { display: flex; }
.vs-meeting.vs-full, .vs-meeting.vs-tile-full { border-radius: 0; box-shadow: none; }
.vs-meeting.vs-dragging { opacity: .9; transition: none; }
.vs-meeting button { font: inherit; }
.vs-meeting svg { display: block; flex: none; }

.vs-meeting-header {
  flex: none; height: 37px; display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 0 12px; box-sizing: border-box; background: var(--m-bg); border-bottom: 1px solid var(--m-line); cursor: grab;
}
.vs-meeting.vs-full .vs-meeting-header { cursor: default; }
.vs-meeting-title { font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

.vs-stage { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; padding: 12px 12px 0; }
.vs-stage-main { display: grid; gap: 8px; min-height: 0; }
.vs-stage-side {
  display: none; flex-direction: column; gap: 8px; overflow-y: auto; min-height: 0;
  scrollbar-width: thin; scrollbar-color: var(--m-line) transparent;
}
.vs-meeting.vs-pinned .vs-stage { grid-template-columns: minmax(0, 1fr) min(192px, 45%); }
.vs-meeting.vs-pinned .vs-stage-main { grid-template: minmax(0, 1fr) / minmax(0, 1fr); }
.vs-meeting.vs-pinned .vs-stage-side { display: flex; }
.vs-stage-side .vs-tile { flex: none; aspect-ratio: 16 / 9; }

.vs-meeting-status {
  flex: none; height: 28px; display: flex; align-items: center; padding: 0 12px; font-size: 12px; color: var(--m-ink-muted);
}
.vs-meeting-status.vs-error { color: var(--m-danger); }
.vs-meeting-controls {
  flex: none; height: 59px; display: flex; align-items: center; gap: 8px; padding: 0 12px; box-sizing: border-box;
  background: var(--m-bg); border-top: 1px solid var(--m-line);
}
.vs-meeting .vs-spacer { flex: 1; }
.vs-icon-btn {
  height: 34px; min-width: 40px; padding: 0 12px; display: inline-flex; align-items: center; justify-content: center;
  gap: 6px; box-sizing: border-box; cursor: pointer; white-space: nowrap;
  background: transparent; color: var(--m-ink-muted); border: 1px solid var(--m-line); border-radius: var(--m-radius);
}
.vs-icon-btn:hover { background: var(--m-hover); color: var(--m-ink); }
.vs-icon-btn.vs-on { color: var(--m-ink); }
.vs-icon-btn.vs-active { color: #fff; background: var(--m-speaking); border-color: var(--m-speaking); }
.vs-icon-btn.vs-warn { color: var(--m-brand); }
.vs-icon-btn.vs-small { height: 26px; min-width: 30px; padding: 0; }
.vs-icon-btn.vs-small svg { width: 12px; height: 12px; }
.vs-icon-btn.vs-round { width: 36px; min-width: 36px; height: 36px; padding: 0; border-radius: 50%; }
.vs-icon-btn.vs-round svg { width: 18px; height: 18px; }
.vs-icon-btn.vs-leave { color: #fff; background: var(--m-danger); border-color: var(--m-danger); }
.vs-icon-btn.vs-leave:hover { background: #c3164d; }

/* Fullscreen tile: the pinned tile covers the whole map, nothing else shows. */
.vs-meeting.vs-tile-full { background: #000; }
.vs-meeting.vs-tile-full .vs-meeting-header, .vs-meeting.vs-tile-full .vs-meeting-status,
.vs-meeting.vs-tile-full .vs-meeting-controls, .vs-meeting.vs-tile-full .vs-stage-side { display: none !important; }
.vs-meeting.vs-tile-full .vs-stage { padding: 0; grid-template-columns: minmax(0, 1fr); }
.vs-meeting.vs-tile-full .vs-tile { border-radius: 0; }

.vs-tile {
  position: relative; min-width: 0; min-height: 0; border-radius: var(--m-radius); overflow: hidden; background: var(--m-muted);
  display: grid; place-items: center;
}
.vs-tile::after {
  content: ""; position: absolute; inset: 0; border-radius: inherit; pointer-events: none;
  box-shadow: inset 0 0 0 2px transparent; transition: box-shadow .15s;
}
.vs-tile.vs-speaking::after { box-shadow: inset 0 0 0 2px var(--m-speaking); }
.vs-tile.vs-share { background: #000; }
.vs-tile video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.vs-tile.vs-share video { object-fit: contain; }
.vs-tile video.vs-mirror { transform: scaleX(-1); }
.vs-tile-face {
  width: 48px; height: 48px; border-radius: 50%; background: var(--m-brand) center/cover; color: var(--m-on-brand);
  display: grid; place-items: center; font-size: 18px; font-weight: 900;
}
.vs-tile-name {
  position: absolute; left: 6px; bottom: 4px; max-width: calc(100% - 40px); height: 20px; padding: 0 6px;
  display: flex; align-items: center; border-radius: 4px; background: rgba(0,0,0,.5); color: #fff; font-size: 12px;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; box-sizing: border-box;
}
.vs-tile-muted {
  position: absolute; right: 4px; bottom: 4px; width: 20px; height: 20px; border-radius: 50%;
  display: grid; place-items: center; background: rgba(0,0,0,.5); color: #fff;
}
.vs-tile-muted svg { width: 12px; height: 12px; }
.vs-tile-btns {
  position: absolute; inset: 0; display: none; align-items: center; justify-content: center; gap: 8px;
  background: rgba(0,0,0,.4); border-radius: inherit;
}
.vs-tile:hover .vs-tile-btns { display: flex; }
.vs-meeting.vs-tile-full .vs-tile:hover .vs-tile-btns { display: none; }
.vs-meeting.vs-tile-full.vs-pointer .vs-tile .vs-tile-btns { display: flex; }
.vs-tile-btns button {
  width: 28px; height: 24px; padding: 0; display: grid; place-items: center; cursor: pointer;
  border: 0; border-radius: var(--m-radius); background: var(--m-surface); color: var(--m-ink);
}
.vs-tile-btns button.vs-on { color: var(--m-brand); }
.vs-tile-btns svg { width: 12px; height: 12px; }

/* The minimap moves out from under a docked meeting card. */
html.vs-in-meeting .vs-view canvas.vs-minimap { right: auto; left: 12px; }
`;

export function injectStyles() {
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.append(style);
}
