# Tilesets

A tileset is the art of the pixelated and the 3D pixelated map. The default one is in `static/tileset/`. This page is
the format, so you can make your own.

## What a tileset can and can't change

The map stores tile **numbers**. What each number means is fixed in
[`src/map/tiles.json`](../src/map/tiles.json): name, size in tiles, and whether you can stand on
it. A tileset only says what each number **looks like**. So changing the
tileset never changes the map or its obstacles.

Numbers never change meaning and are never reused. New tiles get new numbers.

## Files

A tileset is a zip with these files at its top level:

```
tileset.json
floors/8-planks_light.png
walls/106-red_brick.png
objects/18-computer_desk.png
avatars/0-person1_a.png
```

Only the number before the first `-` counts. The rest of the name is for you. All pictures are PNGs
with transparency, and one map tile is 16×16 pixels.

Upload the zip with **Edit > Change tileset** on the map. It replaces the tileset, avatars included,
**for the whole workspace**. Anyone can change it, and the newest one counts. The zip (up to 10 MB) is
shared as a file in `#virtual-space`, and a `TILESET <file>` message there points to it. To check a folder against most of these rules, run
`TILESET=<folder> bun test test/tileset.test.ts`.

A tile with no picture uses the default tileset's, so a tileset can be partial.

### tileset.json

```json
{ "format": 1, "name": "My tiles", "credits": "Who made them", "wallTop": "#2b2a33" }
```

`format` is always 1. `wallTop` is the color of the top of the walls. `credits` is optional.

### floors/

One of:
- **16×16**: repeated on every tile. Must join up with itself on all sides.
- **752×16**: 47 pictures side by side, one for each way the floor can meet other floors, for floors
  with edges (carpets, paths). See [Floor edges](#floor-edges). Leave the outside of the edge
  transparent: the grass shows there, or for carpets the floor next to them.

Floor 0 is the ground everywhere else. It must be 16×16 with no transparency.

### walls/

The side of the wall you see from the front, **32 high**. Either 16 wide (repeated) or 32 wide (the
left half on even columns, the right half on odd ones).

### objects/

Furniture, with its size (`w`×`h` tiles) in `tiles.json`. The picture is centered on those tiles and
its bottom edge sits on their bottom edge. It can be:
- **taller**, for things that stand up: the extra part covers what is behind;
- **wider**, for shadows and leaves: the extra part sticks out equally on both sides.

The width must be an even number, so the picture can be centered.

### avatars/

One sheet per person: 4 columns × 4 rows of square frames, of any size (the default uses 16×16
frames, so 64×64 sheets).

| | Column 1 | Column 2 | Column 3 | Column 4 |
|---|---|---|---|---|
| **Row 1**: facing down | standing | step | standing | other step |
| **Row 2**: facing left | standing | step | standing | other step |
| **Row 3**: facing right | standing | step | standing | other step |
| **Row 4**: facing up | standing | step | standing | other step |

Frames are centered on the person's tile, with the feet at the bottom.

Number avatars from 0 without gaps. People keep their avatar's number when the
tileset changes, and tilesets can have different amounts: with N avatars, number A shows picture `A mod N`.

## 3D

This is the **3D pixelated** view. The **pixelated** view uses only the pictures, seen straight from above.

The map is drawn in 3D with WebGL, with the camera of Pokémon Platinum (59° down, with perspective). One
tile is 16 units wide. x goes right, y up, z towards the viewer.
- **Floors** lie flat on the ground. Indoor floors (`raised` in `tiles.json`) get a step down to
  the grass outside, if they are 16×16. The others have edges of their own.
- **Walls** are blocks 48 units high: the picture is stretched over each open side, and the top has the
  `wallTop` color. While someone edits the map, they see low walls.
- **Avatars** are pictures that face the camera.
- **Furniture** is a picture that faces the camera, with a shadow made from it, or a **3D model**.

### Models

To give an object a model, add `objects/<number>-<name>.json` next to its picture. The picture is still
needed, for the list of tiles.

```json
{ "parts": [{
  "kind": "solid",
  "image": "data:image/png;base64,...",
  "wrap": ["clamp", "repeat"],
  "alpha": 1,
  "vertices": [-8, 0, 8, 0, 1, 1, 1, 1]
}] }
```

- `vertices`: 8 numbers for each corner of each triangle: `x, y, z, u, v, r, g, b`. The origin is the
  middle of the object's tiles, on the ground. `u, v` go from 0 to 1 from the top left of the image.
  `r, g, b` (0 to 1) multiply its color.
- `kind`: `solid`; `glass`, drawn last, for see-through parts; or `shadow`, drawn on the ground under
  everything.
- `wrap`: outside 0 to 1, across and down: `clamp`, `repeat` or `mirror`.

## Walking rules

From `tiles.json`, the same in every tileset and in both map views:
- Floors can be walked on.
- Walls block.
- Objects block every tile they cover, unless they have a `seat`. Then you can walk on them, and
  `seat` is how many pixels higher you are drawn.

## Floor edges

Floors only have an edge next to grass. Two other floors, such as stone and wood, meet in a straight
line. Carpets (`rug` in `tiles.json`) are different: they show their edge on other floors too.

Each of the 8 neighbors adds a number when there is no edge towards it:

| | | |
|---|---|---|
| NW 128 | N 1 | NE 2 |
| W 64 | | E 4 |
| SW 32 | S 16 | SE 8 |

A corner only counts when both sides next to it do (NE needs N and E). That leaves 47 possible
sums. The pictures are in this order, left to right:

```
0 1 4 5 7 16 17 20 21 23 28 29 31 64 65 68
69 71 80 81 84 85 87 92 93 95 112 113 116 117 119 124
125 127 193 197 199 209 213 215 221 223 241 245 247 253 255
```

So the first picture is a tile on its own, and the last is one without any edge.
