"""Build the default tileset (static/tileset/) from two CC0 packs by Kenney.

Usage: python3 scripts/build-tileset.py <RPG Urban Pack dir> <Roguelike Indoor pack dir>

Packs: https://opengameart.org/content/rpg-urban-pack
       https://opengameart.org/content/roguelike-indoor-pack
Needs Pillow. The result is committed, so this only runs when the art changes.
The format is described in docs/tileset.md. Tiles the packs lack (computers, TVs, plain
floors and walls) are drawn here.
"""
import colorsys
import json
import random
import shutil
import sys
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "static/tileset"
TILES = json.loads((ROOT / "src/map/tiles.json").read_text())
URBAN = Image.open(Path(sys.argv[1]) / "Tilemap/tilemap_packed.png").convert("RGBA")
INDOOR = Image.open(Path(sys.argv[2]) / "Spritesheet/roguelikeIndoor_transparent.png").convert("RGBA")
T = 16
WOOD, WOOD_DARK, OUTLINE = "#c9a27c", "#a9764a", "#8a5a34"


def U(c, r):
    return URBAN.crop((c * T, r * T, c * T + T, r * T + T))


def I(c, r):
    return INDOOR.crop((c * 17, r * 17, c * 17 + T, r * 17 + T))


def grid(*rows):
    """Join tiles into one picture."""
    im = Image.new("RGBA", (len(rows[0]) * T, len(rows) * T))
    for y, row in enumerate(rows):
        for x, tile in enumerate(row):
            im.paste(tile, (x * T, y * T))
    return im


def tint(im, color, only_orange=False):
    """Recolor, keeping light and dark. only_orange leaves wood and outlines alone."""
    h, s, _ = colorsys.rgb_to_hsv(*(int(color[i:i + 2], 16) / 255 for i in (1, 3, 5)))
    out = im.copy()
    px = out.load()
    for y in range(out.height):
        for x in range(out.width):
            r, g, b, a = px[x, y]
            _, s0, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
            if a and not (only_orange and s0 < 0.7):
                px[x, y] = (*(round(c * 255) for c in colorsys.hsv_to_rgb(h, s, v)), a)
    return out


def canvas(w, h):
    im = Image.new("RGBA", (w, h))
    return im, ImageDraw.Draw(im)


def box(d, xy, fill, outline):
    d.rectangle(xy, fill=fill, outline=outline)


def over(base, *parts, top=0):
    """Put parts (image, x, y) on a picture, with extra room above it."""
    im, _ = canvas(base.width, base.height + top)
    im.alpha_composite(base, (0, top))
    for part, x, y in parts:
        im.alpha_composite(part, (x, y))
    return im


def stretch(im, rows, at=6):
    """Make a table deeper by repeating one pixel row of its top."""
    out, _ = canvas(im.width, im.height + rows)
    out.paste(im.crop((0, 0, im.width, at)), (0, 0))
    line = im.crop((0, at, im.width, at + 1))
    for y in range(rows):
        out.paste(line, (0, at + y))
    out.paste(im.crop((0, at, im.width, im.height)), (0, at + rows))
    return out


def monitor(w=12, h=10, frame="#3b4252", screen="#7fd0e8"):
    im, d = canvas(w, h + 2)
    d.rectangle((w // 2 - 2, h, w // 2 + 1, h + 1), fill=frame)
    box(d, (0, 0, w - 1, h - 1), screen, frame)
    d.line((2, h - 3, w - 5, h - 3), fill="#ffffff")
    d.line((2, 2, 4, 2), fill="#ffffff")
    return im


def keyboard():
    im, d = canvas(9, 3)
    d.rectangle((0, 0, 8, 2), fill="#e8ecf2")
    d.line((1, 1, 7, 1), fill="#9aa3b2")
    return im


def dots(im, points, color, center="#ffe27a"):
    out = im.copy()
    d = ImageDraw.Draw(out)
    for x, y in points:
        d.rectangle((x - 1, y - 1, x + 1, y + 1), fill=color)
        d.point((x, y), fill=center)
    return out


# ---------------------------------------------------------------- floors

def speckle(base, marks, seed):
    im, d = canvas(T, T)
    d.rectangle((0, 0, T, T), fill=base)
    rng = random.Random(seed)
    for _ in range(9):
        x, y = rng.randrange(15), rng.randrange(16)
        d.line((x, y, x + 1, y), fill=rng.choice(marks))
    return im


def planks(light, line, shade):
    im, d = canvas(T, T)
    d.rectangle((0, 0, T, T), fill=light)
    for i in range(4):
        y = i * 4
        d.line((0, y + 3, 15, y + 3), fill=line)
        d.line(((i * 7 + 3) % 16, y, (i * 7 + 3) % 16, y + 2), fill=line)
        d.line(((i * 5 + 6) % 12, y + 1, (i * 5 + 6) % 12 + 3, y + 1), fill=shade)
    return im


def white_tiles():
    im, d = canvas(T, T)
    for x in (0, 8):
        for y in (0, 8):
            d.rectangle((x, y, x + 7, y + 7), fill="#e6ebf0" if (x + y) % 16 else "#f2f5f8")
            d.line((x, y + 7, x + 7, y + 7), fill="#ccd4dd")
            d.line((x + 7, y, x + 7, y + 7), fill="#ccd4dd")
    return im


FLOORS = {
    "grass": U(1, 1), "asphalt": speckle("#5b6075", ["#525669", "#666b82"], 6), "sand": speckle("#ead9a0", ["#dcc686", "#f5e8bb"], 1),
    "dirt": speckle("#b98a5e", ["#a5774d", "#c99b70"], 2), "gravel": speckle("#a9a6b8", ["#9592a6", "#bebbcb"], 3),
    "brick": U(1, 4), "stone_brown": tint(U(9, 4), "#b08d6a"), "stone_blue": U(9, 4),
    "planks_light": planks("#dcb183", "#bd8d5f", "#e8c49b"), "planks_dark": planks("#a06f47", "#7d5233", "#ae7f57"),
    "tiles_white": white_tiles(), "carpet_red": speckle("#b8413f", ["#a83835", "#c44e4a"], 4),
    "carpet_blue": speckle("#4469a8", ["#3b5d98", "#5077b5"], 5),
}

# ---------------------------------------------------------------- walls (the side you see: 32 high)

def plaster(base, accent, trim, pattern):
    im, d = canvas(T, 2 * T)
    d.rectangle((0, 0, T, 32), fill=base)
    if pattern == "stripes":
        for x in (2, 3, 10, 11):
            d.line((x, 0, x, 31), fill=accent)
    elif pattern == "boards":
        for x in (0, 5, 10):
            d.line((x, 0, x, 31), fill=accent)
    elif pattern == "dots":
        for x, y in ((3, 6), (11, 12), (3, 18), (11, 24)):
            d.rectangle((x, y, x + 1, y + 1), fill=accent)
    elif pattern == "panel":
        d.rectangle((2, 16, 13, 25), outline=accent)
    d.rectangle((0, 0, 15, 1), fill=trim)
    d.rectangle((0, 28, 15, 31), fill=trim)
    d.line((0, 27, 15, 27), fill=accent)
    return im


def brick_wall():
    im, d = canvas(T, 2 * T)
    d.rectangle((0, 0, T, 32), fill="#8f3a3a")
    for row in range(8):
        for x in (-4, 4, 12) if row % 2 else (0, 8):
            d.rectangle((x, row * 4, x + 6, row * 4 + 2), fill="#c4504c")
            d.line((x, row * 4, x + 6, row * 4), fill="#d8665f")
    return im


bricks = brick_wall()
WALLS = {
    "wallpaper_blue": plaster("#a9c6e0", "#93b4d3", "#f1ece0", "stripes"),
    "plaster_yellow": plaster("#efdcae", "#dcc48c", "#b98d5f", "dots"),
    "wood_panel": plaster("#b98558", "#94643d", "#7d5233", "boards"),
    "panel_blue": plaster("#e3ecf4", "#8fb5d6", "#6d97bd", "panel"),
    "mansion": plaster("#8f4250", "#a85a64", "#d9b26b", "panel"),
    "red_brick": bricks, "stone_block": tint(bricks, "#9a9aa8"),
    "rock_brown": tint(bricks, "#8c6b52"), "rock_dark": tint(bricks, "#5a5a70"),
}

# ---------------------------------------------------------------- objects

table2 = grid([I(0, 1), I(2, 1)])
cabinet = grid([I(14, 13), I(15, 13)])


def tv(frame, stand):
    screen = monitor(24, 15, frame, "#8fd3ea")
    return over(stand, (screen, 4, 0), top=10)


def terminal():
    im, d = canvas(T, 24)
    box(d, (3, 12, 12, 23), "#5b86b8", "#34507a")
    box(d, (1, 0, 14, 11), "#34507a", "#263a5a")
    d.rectangle((3, 2, 12, 8), fill="#8fe3c0")
    d.rectangle((5, 14, 10, 15), fill="#dfe8f2")
    return im


def server():
    im, d = canvas(T, 28)
    box(d, (2, 0, 13, 27), "#4a5160", "#2b303b")
    for y in range(3, 24, 5):
        d.rectangle((4, y, 11, y + 2), fill="#2b303b")
        d.point((10, y + 1), fill="#5be38a")
        d.point((8, y + 1), fill="#f2c14e")
    return im


def bike_rack():
    im, d = canvas(T, T)
    for x in (1, 6, 11):
        d.arc((x, 3, x + 4, 11), 180, 360, fill="#8d95a6")
        d.line((x, 7, x, 14), fill="#8d95a6")
        d.line((x + 4, 7, x + 4, 14), fill="#6b7283")
    return im


def fridge():
    im, d = canvas(T, 28)
    box(d, (1, 0, 14, 27), "#e4eaf1", "#8c98a8")
    d.line((2, 10, 13, 10), fill="#8c98a8")
    d.line((4, 4, 4, 7), fill="#8c98a8")
    d.line((4, 13, 4, 18), fill="#8c98a8")
    return im


def vending():
    im, d = canvas(T, 28)
    box(d, (1, 0, 14, 27), "#c8413f", "#7c2523")
    d.rectangle((3, 3, 10, 18), fill="#dff1f7")
    for y, colors in ((5, "#e0a030 #4aa564 #3f78c0"), (10, "#3f78c0 #c8413f #e0a030"), (15, "#4aa564 #e0a030 #c8413f")):
        for i, c in enumerate(colors.split()):
            d.rectangle((4 + i * 2, y, 4 + i * 2, y + 2), fill=c)
    d.rectangle((12, 6, 13, 9), fill="#f2d16b")
    d.rectangle((3, 21, 10, 24), fill="#3a1514")
    return im


def bookshelf():
    im, d = canvas(32, 30)
    box(d, (0, 0, 31, 29), WOOD_DARK, OUTLINE)
    rng = random.Random(7)
    for y in (3, 12, 21):
        d.rectangle((2, y, 29, y + 6), fill="#5e3c22")
        x = 2
        while x < 28:
            d.rectangle((x, y + rng.randrange(2), x + 1, y + 6), fill=rng.choice(["#c8413f", "#3f78c0", "#4aa564", "#e0b04a", "#e8e2d0"]))
            x += rng.choice([2, 2, 3])
    return im


def vehicle(color):
    return tint(URBAN.crop((341, 272, 363, 288)), color)


stool = I(17, 3)
bed = stretch(grid([I(14, 6), I(15, 6)]), 14, at=10)
hedge = grid([U(4, 12), U(5, 12), U(6, 12)])
OBJECTS = {
    "trashcan_green": tint(U(10, 10), "#4fae74"), "trashcan_blue": U(8, 11),
    "tv_blue": tv("#34507a", cabinet), "tv_white": tv("#c3ccd8", grid([I(0, 12), I(1, 12)])),
    "table_1x1": I(7, 4), "table_2x1": table2, "table_1x2": grid([I(5, 0)], [I(5, 2)]),
    "table_2x2": stretch(table2, 16), "table_glass": tint(stretch(table2, 16), "#8fc8dc"),
    "stool_red": tint(stool, "#d8504a"), "stool_yellow": tint(stool, "#e8c04a"), "stool_wood": stool,
    "stool_blue": tint(stool, "#4a86d8"), "cushion_purple": tint(stool, "#a05ac0"),
    "sofa_blue": tint(grid([I(4, 7), I(7, 7)]), "#4a7fc8"),
    "bench_facing_left": grid([I(26, 11)], [I(26, 12)]), "bench_facing_right": grid([I(25, 11)], [I(25, 12)]),
    "computer_desk": over(table2, (monitor(), 4, 0), (keyboard(), 18, 13), top=6),
    "computer_terminal": terminal(),
    "computer_corner_desk": over(stretch(table2, 32), (monitor(), 3, 0), (monitor(), 17, 0), (keyboard(), 5, 18), (keyboard(), 18, 18), top=4),
    "server": server(), "bike_rack": bike_rack(), "vehicle_red": vehicle("#d8504a"), "vehicle_green": vehicle("#4aa564"),
    "plant_big": I(16, 0), "plant_small": I(17, 0), "topiary": grid([U(17, 8)], [U(17, 10)]),
    "plant_red_flowers": dots(I(16, 0), [(5, 3), (10, 5), (7, 8)], "#e0483e"), "cypress": grid([U(16, 8)], [U(16, 10)]),
    "tulips": U(4, 11), "flower_vase": dots(I(17, 0), [(4, 4), (8, 2), (11, 5)], "#f4f0ff"),
    "flower_box": dots(dots(hedge, [(6, 4), (22, 3), (38, 4)], "#e0483e"), [(13, 3), (30, 5), (44, 3)], "#5a8fe0"),
    "bush": U(22, 8), "bush_planter": U(5, 11), "bookshelf": bookshelf(), "drawers": grid([I(0, 17), I(1, 17)]),
    "fridge": fridge(), "stove": grid([I(14, 14), I(15, 14)]), "bed": bed, "vending_machine": vending(),
    "crates": grid([U(3, 10), U(3, 10)], [U(3, 10), U(3, 10)]), "signpost": U(7, 8),
}

# ---------------------------------------------------------------- avatars

def recolor_clothes(im, turn):
    """Turn the hue of everything but skin, hair and outlines."""
    out = im.copy()
    px = out.load()
    for y in range(out.height):
        for x in range(out.width):
            r, g, b, a = px[x, y]
            h, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
            if a and s > 0.12 and not 5 / 360 < h < 50 / 360:
                px[x, y] = (*(round(c * 255) for c in colorsys.hsv_to_rgb((h + turn) % 1, s, v)), a)
    return out


def avatars():
    """The pack has columns left, down, up, right and rows stand, step, step."""
    for variant in range(4):
        for person in range(6):
            sheet, _ = canvas(4 * T, 4 * T)
            for row, column in enumerate((24, 23, 26, 25)):  # down, left, right, up
                for col, frame in enumerate((0, 1, 0, 2)):
                    sheet.paste(U(column, person * 3 + frame), (col * T, row * T))
            yield f"person{person + 1}_{'abcd'[variant]}", recolor_clothes(sheet, variant / 4) if variant else sheet


def main():
    shutil.rmtree(OUT, ignore_errors=True)
    for kind, art in (("floors", FLOORS), ("walls", WALLS), ("objects", OBJECTS)):
        (OUT / kind).mkdir(parents=True)
        for tile in TILES[kind]:
            art[tile["name"]].save(OUT / kind / f"{tile['id']}-{tile['name']}.png", optimize=True)
    (OUT / "avatars").mkdir()
    for i, (name, sheet) in enumerate(avatars()):
        sheet.save(OUT / "avatars" / f"{i}-{name}.png", optimize=True)
    info = {"format": 1, "name": "Kenney", "credits": "Kenney (www.kenney.nl), CC0", "wallTop": "#2b2a33"}
    (OUT / "tileset.json").write_text(json.dumps(info, indent=2) + "\n")


main()
