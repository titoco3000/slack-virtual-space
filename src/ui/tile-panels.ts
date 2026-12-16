/** Panels of the pixelated map: pick a tile to paint with, and pick an avatar and a tileset. */
import type { App } from "../app";
import { floors, objects, walls } from "../map/layout";
import { T } from "./camera";
import { openTileset, type Tileset } from "./tileset";

export type Brush = { kind: "ground" | "objects"; id: number } | { kind: "erase" };

/** A button with a tile on it, drawn whole and as large as fits. */
function tileButton(image: ImageBitmap, crop: [number, number, number, number], title: string, onClick: () => void) {
  const button = document.createElement("button");
  button.className = "vs-swatch";
  button.title = title;
  const canvas = document.createElement("canvas");
  const [x, y, w, h] = crop;
  canvas.width = w;
  canvas.height = h;
  const scale = Math.min(40 / w, 40 / h, 2);
  canvas.style.width = `${w * scale}px`;
  canvas.style.height = `${h * scale}px`;
  canvas.getContext("2d")!.drawImage(image, x, y, w, h, 0, 0, w, h);
  button.append(canvas);
  button.addEventListener("click", onClick);
  return button;
}

const label = (name: string) => name.replaceAll("_", " ");

export class Palette {
  readonly el = document.createElement("div");
  brush: Brush | null = null;

  constructor(private readonly onPick: () => void) {
    this.el.className = "vs-palette";
  }

  render(set: Tileset | null, open: boolean) {
    this.el.classList.toggle("vs-open", open && !!set);
    if (!open || !set) return;
    const scroll = this.el.scrollTop;
    const pick = (brush: Brush) => () => {
      const same = JSON.stringify(brush) === JSON.stringify(this.brush);
      this.brush = same ? null : brush;
      this.onPick();
    };
    const group = (title: string, buttons: HTMLElement[]) => {
      const box = document.createElement("div");
      box.className = "vs-swatches";
      box.append(...buttons);
      const p = document.createElement("p");
      p.textContent = title;
      return [p, box];
    };
    const mark = (b: HTMLElement, brush: Brush) => {
      b.classList.toggle("vs-on", JSON.stringify(brush) === JSON.stringify(this.brush));
      return b;
    };
    const tile = (kind: "ground" | "objects", id: number, name: string, image: ImageBitmap | undefined, crop?: [number, number, number, number]) => {
      if (!image) return [];
      const brush: Brush = { kind, id };
      return [mark(tileButton(image, crop ?? [0, 0, image.width, image.height], label(name), pick(brush)), brush)];
    };
    const erase = document.createElement("button");
    erase.className = "vs-btn";
    erase.textContent = "Erase";
    erase.addEventListener("click", pick({ kind: "erase" }));
    mark(erase, { kind: "erase" });
    this.el.replaceChildren(
      ...group(this.brush ? "Click or drag anywhere on the map to paint. Click the tile again to stop." : "Pick a tile to paint with.", [erase]),
      ...group("Floors", [...floors.values()].flatMap((t) => {
        const image = set.floors.get(t.id);
        // The last of the 47 pictures is the one with no edges.
        return tile("ground", t.id, t.name, image, image && [image.width - T, 0, T, T]);
      })),
      ...group("Walls", [...walls.values()].flatMap((t) => tile("ground", t.id, t.name, set.walls.get(t.id)))),
      ...group("Furniture", [...objects.values()].flatMap((t) => tile("objects", t.id, t.name, set.objects.get(t.id)))),
    );
    this.el.scrollTop = scroll;
  }
}

export type LookTab = "avatar" | "tileset";

export class LookPanel {
  readonly el = document.createElement("div");
  /** What it shows, null when closed. */
  tab: LookTab | null = null;
  private message = "";

  constructor(
    private readonly app: App,
    private readonly getTileset: () => Tileset | null,
    private readonly onShow: () => void,
  ) {
    this.el.className = "vs-palette";
  }

  /** Shows a tab, or closes the panel. */
  show(tab: LookTab | null) {
    this.tab = tab;
    this.message = "";
    this.onShow();
  }

  render() {
    this.el.classList.toggle("vs-open", !!this.tab);
    if (!this.tab) return;
    const scroll = this.el.scrollTop;
    const text = (t: string) => {
      const p = document.createElement("p");
      p.textContent = t;
      return p;
    };
    const title = document.createElement("h3");
    title.textContent = this.tab === "avatar" ? "Choose your avatar" : "Map tileset";
    const close = document.createElement("button");
    close.className = "vs-btn vs-close";
    close.textContent = "Close";
    close.addEventListener("click", () => this.show(null));
    const set = this.getTileset();
    const body = !set ? [text("Loading…")] : this.tab === "avatar" ? this.avatars(set, text) : this.tileset(set, text);
    this.el.replaceChildren(close, title, ...body);
    if (this.message) this.el.append(text(this.message));
    this.el.scrollTop = scroll;
  }

  private avatars(set: Tileset, text: (t: string) => HTMLElement): HTMLElement[] {
    const avatars = document.createElement("div");
    avatars.className = "vs-swatches";
    const mine = this.app.avatarOf(this.app.me) % set.avatars.length;
    avatars.append(
      ...set.avatars.map((sheet, i) => {
        const size = sheet.width / 4;
        const b = tileButton(sheet, [0, 0, size, size], `Avatar ${i + 1}`, () => {
          void this.app.setAvatar(i).catch((e: Error) => this.say(e.message)).then(() => this.render());
        });
        b.classList.toggle("vs-on", i === mine);
        return b;
      }),
    );
    return [text("Click one. Everyone on the pixelated map sees you with it."), avatars];
  }

  private tileset(set: Tileset, text: (t: string) => HTMLElement): HTMLElement[] {
    const file = document.createElement("input");
    file.type = "file";
    file.accept = ".zip";
    file.hidden = true;
    file.addEventListener("change", () => {
      if (file.files?.[0]) void this.change(file.files[0]);
    });
    const row = document.createElement("div");
    row.className = "vs-row";
    const button = (name: string, fn: () => void) => {
      const b = document.createElement("button");
      b.className = "vs-btn";
      b.textContent = name;
      b.addEventListener("click", fn);
      row.append(b);
    };
    button("Upload tileset (.zip)", () => file.click());
    button("Back to the default", () => void this.change(null));
    return [
      text(`In use: ${set.name}`),
      text("A tileset is the pictures of the floors, walls, furniture and avatars. Changing it changes the map for the whole workspace."),
      row,
      file,
    ];
  }

  private say(message: string) {
    this.message = message;
    this.render();
  }

  /** The map loads the new tileset when the store changes, here as for everyone else. */
  private async change(zip: File | null) {
    try {
      this.say(zip ? "Uploading…" : "Changing…");
      if (zip) await openTileset(zip); // don't share a broken one
      await this.app.shareTileset(zip);
      this.say("Done. Everyone in the workspace gets it now.");
    } catch (e) {
      this.say(`Couldn't change the tileset: ${(e as Error).message}`);
    }
  }
}
