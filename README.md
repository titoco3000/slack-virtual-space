# Slack Virtual Space

A chrome extension to better ultilize Slack's 'Huddles'. 

Adds a game-like map that users can use to move between huddles, creating a virtual office. All communication and synchronization uses Slack's systems.

First run in a workspace creates `#virtual-space`, the state channel (if nobody has yet). Mute
it; the extension writes positions there. It also creates a [canvas](docs/canvas.md#how-the-map-uses-it)
with the map itself: areas, floors, walls and furniture. No other channels are created: proximity and
personal-area huddles happen in DMs.

Everything about the map is in its sidebar: zoom buttons, and these tabs.
- **People**: who is on the map and in which meeting.
- **Edit**: move areas and paint floors, walls and furniture. Anyone can paint anywhere. Drag to move the
  map; while painting, hold Space or use the middle mouse button. The arrow keys and WASD move it too.
- **Avatar**: pick your avatar.
- **View**: basic, pixelated or 3D pixelated, only for you. Also the [tileset](docs/tileset.md), which
  changes for the whole workspace.

## Install

```sh
curl -fsSL https://github.com/titoco3000/slack-virtual-space/releases/latest/download/slack-virtual-space.zip -o /tmp/svs.zip && rm -rf ~/slack-virtual-space && unzip -q /tmp/svs.zip -d ~/slack-virtual-space
```

Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**
and pick `~/slack-virtual-space`. Then open Slack normally.

To update, run the same command, then click reload on the extension in `chrome://extensions`.

## Development

```sh
make install   # dependencies
make run       # rebuild dist/ on change
make test      # unit tests (protocol, store, pathfinding, huddle rules, motion)
make zip       # dist/ as a zip for teammates
make release   # bump version, tag, push, publish zip as a GitHub release (BUMP=patch|minor|major|x.y.z)
```

Load `dist/` in `chrome://extensions` (Developer mode, Load unpacked), then open
`https://app.slack.com/client/...`. A **Map** item appears in the left rail.

Slack's API was reverse-engineered using this command:

    bunx github:titoco3000/web-client-recorder --website https://app.slack.com/client/TGB0XN7UG/D09L9SW0NNT

## Credits

Default tileset: [RPG Urban Pack](https://opengameart.org/content/rpg-urban-pack) and
[Roguelike Indoor Pack](https://opengameart.org/content/roguelike-indoor-pack) by Kenney (CC0).
