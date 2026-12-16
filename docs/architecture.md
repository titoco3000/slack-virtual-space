| Path | What |
|------|------|
| `src/main-world.ts` | Page-world hook on Slack's WebSocket: forwards events, merges presence subscriptions |
| `src/content.ts` | Content script entry: session, UI mount |
| `src/app.ts` | Orchestrator: state channel, presence, motion, position sync, huddle rules loop, area edits |
| `src/slack/` | Internal API client, canvas reading and writing, page bridge |
| `src/state/` | Message protocol, area lines and store (newest/oldest-wins resolution) |
| `src/map/` | Geometry, A*, motion, area placement, tiles and room designs |
| `src/huddle/` | Rules (zones, proximity, DM huddles, invites), huddle tracker, Chime media |
| `src/ui/` | Rail item, map view with its 2D and 3D renderers, tilesets, edit tools, people list, huddle bar |