/** Sidebar panels: pick a tile to paint with, pick an avatar, and pick a view and a tileset. */
import type { App } from "../app";
import { floors, objects, walls } from "../map/layout";
import { T } from "./camera";
import type { Tool } from "./editor";
import { MAP_ICONS } from "./icons";
import { iconButton, setOn } from "./map-bar";
import { openTileset, type Tileset } from "./tileset";
import { MODES, type MapView, type Mode } from "./view";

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

  /** Shows the tiles of a tool; nothing for tools without tiles. */
  render(set: Tileset | null, tool: Tool | null) {
    const open = !!set && (tool === "floors" || tool === "walls" || tool === "furniture");
    this.el.classList.toggle("vs-open", open);
    if (!open) return;
    const tile = (kind: "ground" | "objects", id: number, name: string, image: ImageBitmap | undefined, crop?: [number, number, number, number]) => {
      if (!image) return [];
      const on = this.brush?.kind === kind && this.brush.id === id;
      const b = tileButton(image, crop ?? [0, 0, image.width, image.height], label(name), () => {
        this.brush = on ? null : { kind, id };
        this.onPick();
      });
      setOn(b, on);
      return [b];
    };
    const box = document.createElement("div");
    box.className = "vs-swatches";
    if (tool === "floors") {
      box.append(...[...floors.values()].flatMap((t) => {
        const image = set.floors.get(t.id);
        // The last of the 47 pictures is the one with no edges.
        return tile("ground", t.id, t.name, image, image && [image.width - T, 0, T, T]);
      }));
    } else if (tool === "walls") {
      box.append(...[...walls.values()].flatMap((t) => tile("ground", t.id, t.name, set.walls.get(t.id))));
    } else {
      box.append(...[...objects.values()].flatMap((t) => tile("objects", t.id, t.name, set.objects.get(t.id))));
    }
    this.el.replaceChildren(box);
  }
}

/** The Avatar and View tabs. */
export class LookPanel {
  readonly el = document.createElement("div");
  private message = "";

  constructor(
    private readonly app: App,
    private readonly view: MapView,
  ) {
    this.el.className = "vs-palette";
  }

  clearMessage() {
    this.message = "";
  }

  render() {
    const { tab, tileset } = this.view;
    const open = tab === "avatar" || tab === "view";
    this.el.classList.toggle("vs-open", open);
    if (!open) return;
    const text = (t: string) => {
      const p = document.createElement("p");
      p.textContent = t;
      return p;
    };
    const body = !tileset ? [text("Loading…")] : tab === "avatar" ? this.avatars(tileset, text) : this.tileset(tileset, text);
    this.el.replaceChildren(...(tab === "view" ? this.modes() : []), ...body);
    if (this.message) this.el.append(text(this.message));
  }

  private modes(): HTMLElement[] {
    const title = document.createElement("h3");
    title.textContent = "View";
    const cards = document.createElement("div");
    cards.className = "vs-cards";
    for (const [mode, name] of Object.entries(MODES) as [Mode, string][]) {
      const b = iconButton("vs-card", MAP_ICONS[mode], name, `${name} view, only for you`, () => this.view.setMode(mode));
      setOn(b, mode === this.view.mode);
      cards.append(b);
    }
    const tileset = document.createElement("h3");
    tileset.textContent = "Tileset";
    return [title, cards, tileset];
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
        setOn(b, i === mine);
        return b;
      }),
    );
    const basic = this.view.mode === "basic";
    return [text(`Click one. Everyone on a pixelated view sees you with it.${basic ? " You are on the basic view, which shows photos." : ""}`), avatars];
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
    row.append(
      iconButton("vs-btn", MAP_ICONS.upload, "Upload (.zip)", "Upload a tileset", () => file.click()),
      iconButton("vs-btn", MAP_ICONS.reset, "Default", "Back to the default tileset", () => void this.change(null)),
    );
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
