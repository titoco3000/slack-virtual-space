# Slack Virtual Space

To better ultilize Slack's 'Huddles' I want to create a client that shows users on a 2D map, similar to how Gather or Sowork do. Each user will get a set area on the map, some specified channels get their own area on a map.
There will be a channel that only stores shared info: players X,Y position, claimed areas position, etc. When a user moves in the map, the system edits their position message to mirror the chosen position. For example, if the user Tito moves, a message by them in the channel might read "MAP12,412". When someone opens the custom client, the system checks that Tito is online, seeks their MAP message and draws the avatar in the corresponding position.

Will a chrome extension be enough to do that? Or even a slack plugin? Or do we need a custom app, using electron and posing as the real website?

We can record the communication with the API using this:

    bunx github:titoco3000/web-client-recorder --website https://app.slack.com/client/TGB0XN7UG/D09L9SW0NNT

There are already recordings that need to be organized into proper docs in ./output

## Docs

See [docs/](docs/README.md). Short answer: a Chrome extension on `app.slack.com` is enough; see [docs/architecture.md](docs/architecture.md).

## Development

```sh
make install   # dependencies
make run       # rebuild dist/ on change
make test      # unit tests (protocol, store, pathfinding, huddle rules, motion)
make zip       # dist/ as a zip for teammates
```

Load `dist/` in `chrome://extensions` (Developer mode, Load unpacked), then open
`https://app.slack.com/client/...`. A **Map** item appears in the left rail.

First run in a workspace creates `#virtual-space`, the state channel (if nobody has yet). Mute
it; the extension writes positions and areas there. No other channels are created: proximity
and personal-area huddles happen in DMs.

Layout:

| Path | What |
|------|------|
| `src/main-world.ts` | Page-world hook on Slack's WebSocket: forwards events, merges presence subscriptions |
| `src/content.ts` | Content script entry: session, UI mount |
| `src/app.ts` | Orchestrator: state channel, presence, motion, position sync, huddle rules loop, area edits |
| `src/slack/` | Internal API client and page bridge |
| `src/state/` | Message protocol and store (newest/oldest-wins resolution) |
| `src/map/` | Geometry, A*, motion, random area placement |
| `src/huddle/` | Rules (zones, proximity, DM huddles, invites), huddle tracker, Chime media |
| `src/ui/` | Rail item, canvas map view, edit panel, huddle bar |
