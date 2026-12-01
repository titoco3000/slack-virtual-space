# Realtime WebSocket (`wss-primary.slack.com`)

JSON text frames. Opened right after boot; reconnects use `reconnect_url` events.

## Handshake and keepalive
```
IN  {"type":"hello","fast_reconnect":false,"region":"sa-east-1","start":true,"host_id":"gatewayserver-gru-4"}
OUT {"type":"ping","id":N}   IN {"type":"pong","reply_to":N}
```

## Presence
Subscribe with the full list of IDs you care about (each call replaces the previous set):
```json
{"type":"presence_sub","ids":["U073UCS51V5","U09M486J33K"],"id":16387}
```
Server replies in batches:
```json
{"type":"presence_change","presence":"active","users":["UPWL0DQ6S","U073UCS51V5"]}
{"type":"presence_change","presence":"away","users":["U04LXBTNTNJ"]}
```
For the map: subscribe to every author of a `MAP` message; hide or grey out `away` users.

## Messages
New message:
```json
{"type":"message","channel":"C0B9FRDGHRP","text":"...","user":"UPWL0DQ6S","ts":"1796147442.723199","event_ts":"1796147442.723199"}
```
Edited message (this is how other clients see a position change):
```json
{"type":"message","subtype":"message_changed","hidden":true,"channel":"C0CNEVC1JAJ",
 "message":{"user":"U073UCS51V5","text":"MAP123,32","ts":"1796149209.682469","edited":{"user":"U073UCS51V5","ts":"1796149217.000000"},"client_msg_id":"..."},
 "previous_message":{"user":"U073UCS51V5","text":"MAP123,321","ts":"1796149209.682469"},
 "ts":"1796149209.682469","event_ts":"1796149217.000300"}
```
The key for a user's position is `message.ts` (the original message ts never changes).
Arrived about 0.2 s after `chat.update` was sent (recorded 2026-12-01T18-19).

Typing: client sends `{"type":"user_typing","channel":"<C>"}`; don't send it from the map.

## Huddle events
| Event | Meaning |
|-------|---------|
| `sh_room_update` | Huddle created or changed (`room` object, see [huddles.md](huddles.md)) |
| `sh_room_join` | Someone joined; `room.participants` = current list |
| `sh_room_leave` | Someone left; `room.participants` = current list |
| `user_huddle_changed` | A user's `profile.huddle_state` changed (full user object) |
| `huddle_invite` | Ring or invite: `channel_id`, `call_id` (room), `sender_user_id`, `free_willy.{meeting,attendee}` (our Chime credentials) |
| `huddle_invite_cancel` | Ring/invite canceled or answered (`channel_id`) |
| `room_update` | Knocks: `channel_id`, `knocking_users`, `knock_status` (`pending`, `accepted` with `free_willy` for the knocker) |
| `ended_huddle_update` | Huddle ended (`huddle` object) |
| `message` subtype `huddle_thread` | "A huddle started" message in the channel, with `room` |

`room.channels[0]` tells which channel (map area) the huddle belongs to.

## Other event types seen (ignore)
`subscription_update`, `tickle`, `user_interaction_changed`, `user_invalidated`,
`file_*`, `visits_changed`, `badge_counts_updated`, `thread_marked`, `channel_updated`,
`reaction_added`, `clear_*_notification`.
