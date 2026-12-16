import mapFolded from "./icons/map-folded.svg" with { type: "text" };

/** First `d` path of an SVG file. */
const pathOf = (svg: string) => /\sd="([^"]+)"/.exec(svg)![1]!;

const icon = (d: string) =>
  `<svg viewBox="0 0 1024 1024" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="${d}"/></svg>`;

const mapPath = pathOf(mapFolded);

/** The outer shape of the folded map: its first subpath (the rest cut out the three panels). */
const outer = mapPath.slice(0, mapPath.search(/z/i) + 1);

/**
 * Rail icons follow Slack's style: an outline when inactive, filled when active. The filled map
 * keeps its two folds as thin cut lines so it still reads as a map.
 */
export const MAP_ICON = icon(mapPath);
export const MAP_ICON_FILLED = `<svg viewBox="0 0 1024 1024" width="20" height="20" fill="currentColor" aria-hidden="true">
  <mask id="vs-map-folds"><rect width="1024" height="1024" fill="#fff"/>
    <path d="M346 300V900M677 130V720" stroke="#000" stroke-width="44" stroke-linecap="round"/></mask>
  <path d="${outer}" mask="url(#vs-map-folds)"/></svg>`;

/** Line icons (Lucide, ISC license), drawn in the current text color. */
export const lineIcon = (body: string, size = 14) =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

const tool = (body: string) => lineIcon(body, 18);
/** Icons of the map's options in the sidebar. */
export const MAP_ICONS = {
  zoomOut: tool(`<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/><path d="M8 11h6"/>`),
  zoomIn: tool(`<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/><path d="M8 11h6"/><path d="M11 8v6"/>`),
  center: tool(`<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>`),
  people: tool(`<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>`),
  edit: tool(`<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>`),
  avatar: tool(`<circle cx="12" cy="12" r="10"/><circle cx="12" cy="10" r="3"/><path d="M6.2 18.5a6 6 0 0 1 11.6 0"/>`),
  view: tool(`<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>`),
  move: tool(`<path d="M12 2v20M2 12h20"/><path d="m9 5 3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3M19 9l3 3-3 3"/>`),
  floors: tool(`<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 12h18M12 3v18"/>`),
  walls: tool(`<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M3 9.3h18M3 14.6h18M9 4v5.3M15 9.3v5.3M9 14.6V20"/>`),
  furniture: tool(`<path d="M6 10V6a3 3 0 0 1 3-3h6a3 3 0 0 1 3 3v4"/><path d="M4 10a2 2 0 0 0-2 2v6h20v-6a2 2 0 0 0-4 0v2H6v-2a2 2 0 0 0-2-2Z"/><path d="M5 18v3M19 18v3"/>`),
  erase: tool(`<path d="m7 21-4.3-4.3a1 1 0 0 1 0-1.4L13 5a2 2 0 0 1 2.8 0L20 9.2a2 2 0 0 1 0 2.8L11 21"/><path d="M22 21H7"/><path d="m7.5 10.5 7 7"/>`),
  area: tool(`<path d="M5 3H3v2M19 3h2v2M5 21H3v-2M19 21h2v-2M9 3h1M14 3h1M9 21h1M14 21h1M3 9v1M3 14v1M21 9v1M21 14v1"/><path d="M12 8v8M8 12h8"/>`),
  basic: tool(`<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="12" cy="12" r="3"/>`),
  pixelated: tool(`<rect x="3" y="3" width="6" height="6"/><rect x="15" y="3" width="6" height="6"/><rect x="9" y="9" width="6" height="6"/><rect x="3" y="15" width="6" height="6"/><rect x="15" y="15" width="6" height="6"/>`),
  "3d": tool(`<path d="m12 2 9 5v10l-9 5-9-5V7Z"/><path d="m3 7 9 5 9-5M12 12v10"/>`),
  upload: tool(`<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 8 5-5 5 5M12 3v12"/>`),
  reset: tool(`<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>`),
  trash: tool(`<path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1L5 6M10 11v6M14 11v6"/>`),
  cancel: tool(`<path d="M18 6 6 18M6 6l12 12"/>`),
};
