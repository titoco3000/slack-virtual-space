# Slack Virtual Space: docs

Notes reverse-engineered from the Slack web client (`app.slack.com`), recorded with
`web-client-recorder`. Source recording: `output/logs/2026-12-01T17-46-20-628Z/` and `output/logs/2026-12-01T18-19-54-661Z/`.

| Doc | What it covers |
|-----|----------------|
| [implementation-plan.md](implementation-plan.md) | Plan for the Map view extension |
| [architecture.md](architecture.md) | Extension vs Slack app vs Electron; recommended design |
| [auth.md](auth.md) | How the web client authenticates (xoxc token + `d` cookie) |
| [http-api.md](http-api.md) | Internal HTTP endpoints (`/api/*` and `edgeapi`) we care about |
| [websocket.md](websocket.md) | Realtime gateway (`wss-primary.slack.com`): presence, messages, huddles |
| [canvas.md](canvas.md) | Canvases (Quip documents): create, edit, live edits, permissions, and how the map's tiles are stored in one |
| [tileset.md](tileset.md) | Tileset format: files, sizes, walking rules, making your own |
| [huddles.md](huddles.md) | Huddle lifecycle: `rooms.join`, Amazon Chime media, WS events |
| [recording.md](recording.md) | How to record, what the files contain, gaps still to record |

## Key findings

1. **Presence** is pushed over the WebSocket: send `presence_sub` with user IDs,
   receive `presence_change` (`active` / `away`). No polling needed.
2. **Message edits** arrive to every channel member as `message` with
   `subtype: "message_changed"`. A "position message" per user in a state channel
   gives realtime position sync for free.
3. **Huddles** are joined with `POST /api/rooms.join {channel_id}`. The response holds
   a full Amazon Chime SDK meeting + attendee (`JoinToken`). Media goes over Chime,
   not Slack. Huddle membership changes arrive as `sh_room_join` / `sh_room_leave` /
   `sh_room_update` over the WebSocket.
4. Every huddle has a `huddle_link` (`https://app.slack.com/huddle/<team>/<channel>`)
   that opens Slack and joins it. That works even without internal APIs.
