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
