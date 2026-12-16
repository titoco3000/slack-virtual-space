/** Loads tilesets: the default one shipped with the extension, or a zip. See docs/tileset.md. */
import type { Wrap } from "./gl";
import tiles from "../map/tiles.json";

export interface Tileset {
  name: string;
  wallTop: string;
  floors: Map<number, ImageBitmap>;
  walls: Map<number, ImageBitmap>;
  objects: Map<number, ImageBitmap>;
  /** 3D models of some objects. The others stand as pictures. */
  models: Map<number, ModelPart[]>;
  /** In order of their number. */
  avatars: ImageBitmap[];
}

export interface ModelPart {
  kind: "solid" | "glass" | "shadow";
  image: ImageBitmap;
  wrap: [Wrap, Wrap];
  alpha: number;
  /** x, y, z, u, v, r, g, b for each corner of each triangle. */
  vertices: number[];
}

/** Everyone in the workspace downloads it. */
const MAX_ZIP_SIZE = 10 * 1024 * 1024;
const KINDS = ["floors", "walls", "objects", "avatars"] as const;
type Kind = (typeof KINDS)[number];

const SIZE_RULES: Record<Kind, [(im: ImageBitmap, id: number) => boolean, string]> = {
  floors: [(im, id) => im.height === 16 && (im.width === 16 || (im.width === 752 && id !== 0)), "16×16 or 752×16 (floor 0: 16×16)"],
  walls: [(im) => im.height === 32 && (im.width === 16 || im.width === 32), "16×32 or 32×32"],
  objects: [(im) => im.width % 2 === 0, "an even number of pixels wide"],
  avatars: [(im) => im.width === im.height && im.width % 4 === 0, "square, with 4×4 frames"],
};

const bitmap = (blob: Blob) => createImageBitmap(blob, { premultiplyAlpha: "none" });

async function readModel(path: string, blob: Blob): Promise<ModelPart[]> {
  const bad = (why: string) => new Error(`${path}: ${why}`);
  const { parts } = (await blob.text().then(JSON.parse).catch(() => ({}))) as { parts?: (Omit<ModelPart, "image"> & { image: string })[] };
  if (!Array.isArray(parts)) throw bad("has no parts");
  return Promise.all(
    parts.map(async (p) => {
      if (!["solid", "glass", "shadow"].includes(p.kind)) throw bad("kind must be solid, glass or shadow");
      if (!Array.isArray(p.vertices) || p.vertices.length % 24 || !p.vertices.every(Number.isFinite)) throw bad("vertices must be 8 numbers for each corner of each triangle");
      const png = /^data:image\/png;base64,(.+)$/.exec(p.image)?.[1];
      if (!png) throw bad("image must be a PNG data URI");
      const wrap = (w: unknown): Wrap => (w === "repeat" || w === "mirror" ? w : "clamp");
      const image = await bitmap(new Blob([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))])).catch(() => {
        throw bad("has an image that is not a valid PNG");
      });
      return { kind: p.kind, image, wrap: [wrap(p.wrap?.[0]), wrap(p.wrap?.[1])], alpha: Number(p.alpha ?? 1), vertices: p.vertices };
    }),
  );
}

/** Builds a tileset from its files. Tiles it lacks come from `fallback`. */
async function build(files: Map<string, Blob>, fallback?: Tileset): Promise<Tileset> {
  const json = files.get("tileset.json");
  if (!json) throw new Error("tileset.json is missing");
  const info = JSON.parse(await json.text()) as { format?: number; name?: string; wallTop?: string };
  if (info.format !== 1) throw new Error("tileset.json must have \"format\": 1");
  const maps = {} as Record<Kind, Map<number, ImageBitmap>>;
  for (const kind of KINDS) {
    const entries = [...files].filter(([path]) => path.startsWith(`${kind}/`) && /\/\d+(-[^/]*)?\.png$/.test(path));
    const images = await Promise.all(
      entries.map(async ([path, blob]) => {
        const id = Number.parseInt(path.slice(kind.length + 1), 10);
        const image = await bitmap(blob).catch(() => {
          throw new Error(`${path} is not a valid PNG`);
        });
        const [ok, rule] = SIZE_RULES[kind];
        if (!ok(image, id)) throw new Error(`${path} must be ${rule}`);
        return [id, image] as const;
      }),
    );
    maps[kind] = new Map(images);
    if (kind === "avatars") continue;
    for (const t of tiles[kind]) {
      const image = maps[kind].get(t.id) ?? fallback?.[kind].get(t.id);
      if (image) maps[kind].set(t.id, image);
    }
  }
  const models = new Map(
    await Promise.all(
      [...files].flatMap(([path, blob]) => {
        const id = /^objects\/(\d+)(-[^/]*)?\.json$/.exec(path)?.[1];
        return id ? [readModel(path, blob).then((m) => [+id, m] as const)] : [];
      }),
    ),
  );
  const avatars = [...maps.avatars].sort(([a], [b]) => a - b).map(([, image]) => image);
  return {
    name: info.name ?? "Unnamed",
    wallTop: /^#[0-9a-f]{6}$/i.test(info.wallTop ?? "") ? info.wallTop! : "#000000",
    floors: maps.floors,
    walls: maps.walls,
    objects: maps.objects,
    models,
    avatars: avatars.length > 0 ? avatars : (fallback?.avatars ?? []),
  };
}

/** Files of a zip, by path. If tileset.json is inside a folder, paths start from that folder. */
export async function unzip(data: Uint8Array): Promise<Map<string, Blob>> {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let end = data.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("Not a zip file");
  const out = new Map<string, Blob>();
  let p = view.getUint32(end + 16, true);
  for (let n = view.getUint16(end + 10, true); n > 0; n--) {
    if (view.getUint32(p, true) !== 0x02014b50) throw new Error("Damaged zip file");
    const method = view.getUint16(p + 10, true);
    const size = view.getUint32(p + 20, true);
    const nameLength = view.getUint16(p + 28, true);
    const local = view.getUint32(p + 42, true);
    const name = new TextDecoder().decode(data.subarray(p + 46, p + 46 + nameLength));
    p += 46 + nameLength + view.getUint16(p + 30, true) + view.getUint16(p + 32, true);
    if (name.endsWith("/")) continue;
    if (method !== 0 && method !== 8) throw new Error(`${name}: unsupported zip compression`);
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const blob = new Blob([data.slice(start, start + size)]);
    out.set(name, method === 0 ? blob : await new Response(blob.stream().pipeThrough(new DecompressionStream("deflate-raw"))).blob());
  }
  const json = [...out.keys()].filter((k) => k === "tileset.json" || k.endsWith("/tileset.json")).sort((a, b) => a.length - b.length)[0];
  const root = json?.slice(0, -"tileset.json".length) ?? "";
  return new Map([...out].filter(([k]) => k.startsWith(root)).map(([k, v]) => [k.slice(root.length), v]));
}

let defaultTileset: Promise<Tileset> | undefined;
export function loadDefault(): Promise<Tileset> {
  defaultTileset ??= (async () => {
    const get = async (path: string) => (await fetch(chrome.runtime.getURL(`tileset/${path}`))).blob();
    const list = JSON.parse(await (await get("files.json")).text()) as string[];
    return build(new Map(await Promise.all(list.map(async (path) => [path, await get(path)] as const))));
  })();
  return defaultTileset;
}

/** Opens a tileset zip. Throws if it breaks a rule of docs/tileset.md. */
export async function openTileset(zip: Blob): Promise<Tileset> {
  if (zip.size > MAX_ZIP_SIZE) throw new Error("It is larger than 10 MB");
  return build(await unzip(new Uint8Array(await zip.arrayBuffer())), await loadDefault());
}
