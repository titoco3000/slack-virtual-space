# Implementation plan

Build a Chrome extension (Manifest V3) that adds a **Map** item to the Slack web client's
sidebar. The Map view shows a 1000x1000 tile office with every online user and every area.
Walking around starts, joins and leaves huddles. All shared state lives in Slack messages, so
there is no backend.

Recordings this plan is based on: `output/logs/2026-12-01T17-46-20-628Z` (DM and channel
huddles) and `output/logs/2026-12-01T18-19-54-661Z` (create channel, post, edit, huddle
start/leave). API details: [http-api.md](http-api.md), [websocket.md](websocket.md),
[huddles.md](huddles.md).

## Status (2026-12-01)

First implementation is in `src/`. Not yet run against a live workspace.

- Huddle media uses **path B** (own Chime session via `amazon-chime-sdk-js` 3.33.0, the same
  version Slack's client reports). Path A remains the fallback if Slack reacts badly to the
  second "device" in the meeting.
- Pool size is 10 channels (`#vs-huddle-01..10`), not 20.
- Unverified assumptions to check first in a live test: token in `localConfig_v2`,
  `conversations.join` and `chat.delete` params, `is_member` in `channels/search` results,
  `message_deleted` event shape, tab rail selectors, and whether Slack shows our Chime
  session as a second device.

## 1. Requirements

| # | Requirement |
|---|-------------|
| R1 | New sidebar item **Map**. Clicking it replaces the main view, like Home or Activity do. |
| R2 | Map shows all online users (avatars) and all areas on a 1000x1000 tile grid. |
| R3 | Each user gets a random free 5x5 area on first use. |
| R4 | Pencil icon opens edit mode: move own area, add a channel area, edit a channel area. |
| R5 | Movement: arrow keys, WASD, or click a destination tile (avatar pathfinds there). |
| R6 | Two avatars less than 3 tiles apart (outside areas) start a public huddle. |
| R7 | Entering an area with another user in it starts a huddle; entering an area with a huddle joins it. |
| R8 | The huddle UI stays in the same page as Slack. No popup window. |
| R9 (future) | Users place items on the map, edited like a shared document. |

## 2. Architecture

```
app.slack.com tab
 ├─ main-world.js   (world: MAIN, run_at: document_start)
 │    hooks window.WebSocket and fetch, reads xoxc token, bridges events via postMessage
 └─ content.js      (world: ISOLATED)
      ├─ slack/      API client, RTM event bus, presence
      ├─ state/      message protocol, store (users, areas, huddle claims)
      ├─ map/        canvas renderer, camera, input, A* pathfinding
      ├─ huddle/     zone rules, proximity groups, join/leave driver
      └─ ui/         sidebar item, map view, edit mode, channel picker
```

- **No backend, no AWS.** Shared state is Slack messages in one channel; realtime sync is the
  `message_changed` events Slack already pushes to every member.
- **Stack:** TypeScript, `bun build` to bundle, Canvas 2D for the map, plain DOM for panels.
  No UI framework. `bun test` for the pure logic.
- **Makefile:** `install` (`bun install --frozen-lockfile`), `run` (build in watch mode into
  `dist/`, load unpacked), `build`, `zip` (for sharing). No `plan`/`deploy`: there is no infra.

### Talking to Slack

- **HTTP:** same-origin `fetch` to `https://<workspace>.slack.com/api/<method>` with a
  multipart body and `token=<xoxc>`. The `d` cookie goes automatically. Wrap it in
  `api(method, params)` that retries on `ratelimited` using `Retry-After`.
- **Realtime:** patch `WebSocket` in the main world before Slack boots and observe Slack's own
  connection to `wss-primary.slack.com`. Forward the frames we care about (`message`,
  `presence_change`, `sh_room_*`, `user_huddle_changed`) to the content script.
- **Presence:** `presence_sub` *replaces* the subscription list, so sending our own would
  break Slack's. Instead, intercept Slack's outgoing `presence_sub` and union in the IDs of
  all map users; re-send Slack's last list plus ours when our set changes.
- **Token:** read from `localStorage.localConfig_v2.teams[<team_id>].token`, falling back to
  sniffing the `token` field of Slack's own outgoing requests in the fetch hook.

## 3. Shared state protocol

### Channels

| Channel | Kind | Purpose |
|---------|------|---------|
| `#virtual-space` | public | State channel: positions, areas, huddle claims. Muted by users. |
| `#vs-huddle-01` … `#vs-huddle-10` | public | Pool of channels that host proximity and personal-area huddles. A channel holds only one huddle at a time, hence the pool. |
| any existing channel | public | Channel areas use the real channel's huddle. |

Found by name on startup (`edgeapi channels/search`). If missing, the first user creates them
(`conversations.create {name, is_private:false}`) and joins (`conversations.join`). All map
users join all pool channels so they can join any huddle.

### Messages (one line, posted as the user; sent as a `rich_text` block like the web client does, read back from `text`)

| Message | Meaning | Owner | Update rule |
|---------|---------|-------|-------------|
| `MAP<x>,<y>` | Position | each user, exactly one | `chat.update` the same message |
| `MAP<x>,<y>><tx>,<ty>` | Position + walk target | same message | same |
| `AREA:<U id> <x>,<y>,5,5` | User's personal area | that user | `chat.update` |
| `AREA:<C id> <x>,<y>,<w>,<h>` | Channel area | whoever last edited it | new message; newest `ts` per key wins |
| `HUDDLE:<pool C id> area:<U id>` or `HUDDLE:<pool C id> group` | Pool channel claimed for a zone | huddle starter | `chat.delete` when the huddle ends |
| `ITEM:<uuid> ...` (future) | Map item | last editor | same as channel areas |

Rules:
- One `MAP` and one personal `AREA` message per user. Find them on load by author; create if
  missing (the recording confirms `chat.postMessage` with `blocks` and `chat.update` keeping `ts`).
- Channel areas can be edited by anyone, but `chat.update` only works on your own messages,
  so an edit posts a new `AREA:<C id>` message. The newest message for that key wins.
  The editor deletes their own older copies to keep history small.
- Parse with a strict regex; ignore anything else in the channel.
- On load: page through `conversations.history` of `#virtual-space` (limit 200). Keep it
  small by compaction (above), so a full read stays cheap.
- Live: apply `message` (new), `message_changed` (key is `message.ts`; `previous_message`
  also present) and `message_deleted` events for the state channel.

### Write rate

Message edits are rate-limited (public `chat.update` is Tier 3, about 50 per minute; the web
client's limit is unknown). Movement sends:
- On click-to-walk: one update with the target (`MAP x,y>tx,ty`). Other clients run the same
  A* and animate the walk, so no updates are needed while walking.
- On keyboard walk: an update at most every 1.5 s while moving, and one on stop.
- Other clients interpolate between received positions.

## 4. Map view and sidebar (R1, R2)

- Inject a **Map** button into Slack's left tab rail (next to Home, DMs, Activity). Find the
  rail by role/aria-label rather than class names; re-inject on `MutationObserver` when Slack
  re-renders.
- Clicking it: mark the button active, hide Slack's main workspace view with a CSS class on a
  stable ancestor, and mount our full-size view in its place. Clicking any other rail item
  removes the class and unmounts. Slack's top search bar and the rail stay.
- Map rendering: Canvas 2D, tile size 24 px at zoom 1 (map = 24000 px), so draw only visible
  tiles. Camera follows own avatar; mouse wheel zooms (0.25x to 2x); a minimap in a corner
  shows the full 1000x1000 with areas and avatars.
- Layers: floor grid, areas (personal: owner's color + name; channel: `#name` label + member
  count), huddle indicators (pulsing outline when a zone has an active huddle, with participant
  faces), avatars (`image_48` from `edgeapi users/info`, name on hover), own path preview.
- Only users with `presence: active` are drawn; away users are hidden (option: show greyed).

## 5. Personal areas and edit mode (R3, R4)

- **First use:** if the user has no `AREA:<U id>` message, pick a random 5x5 rectangle inside
  the map that overlaps no existing area (retry random spots, then scan). Post it. If two users
  race to the same spot, the older `ts` keeps it and the other client re-rolls.
- **Pencil icon** (top-right of the map view) toggles edit mode:
  - Drag own area to a new spot (snaps to tiles; red if overlapping or out of bounds).
  - **Add channel area:** pick a channel (`edgeapi channels/search`), draw a rectangle (min 3x3,
    max e.g. 50x50), save.
  - **Edit channel area:** select it, move/resize, change channel, or delete (posts a
    tombstone `AREA:<C id> deleted`).
  - Save posts the messages; Escape cancels.
- Validation is client-side: within bounds, no overlaps. On conflicting concurrent edits,
  render the newest valid state and ignore overlapping newer ones.

## 6. Movement (R5)

- **Keyboard:** arrows and WASD move one tile per step (about 8 tiles/s held). Only active when
  the map view has focus, so Slack's composer and shortcuts keep working.
- **Click:** A* on the 1000x1000 grid, 8-directional, binary-heap open set. No obstacles yet,
  so paths are near-straight; walls/items later become blocked tiles. Cap the search (e.g.
  200k nodes) and fall back to a straight line.
- Avatars do not block each other. Area borders are walkable.
- Pathfinding must be deterministic (fixed tie-breaking), because other clients replay it
  from `MAP x,y>tx,ty`.

## 7. Huddle engine (R6, R7, R8)

### Zones

Every user is in exactly one zone, recalculated on every position change:
- `area:<U id>` if inside a personal area,
- `channel:<C id>` if inside a channel area,
- `group:<id>` if outside areas and within proximity of someone else,
- `none` otherwise.

**Proximity:** distance is Chebyshev, `max(|dx|,|dy|)`. "Less than 3 tiles" means distance
≤ 2. Users outside any area form groups as connected components of that graph. To stop flapping
at the edge, stay in a group until distance > 4.

### Which huddle a zone uses

| Zone | Huddle channel |
|------|----------------|
| `channel:<C>` | `<C>` itself |
| `area:<U>` | a pool channel, recorded with `HUDDLE:<pool> area:<U>` |
| `group` | a pool channel, recorded with `HUDDLE:<pool> group` |

Active huddles and their participants come from `edgeapi huddles/info {channel_ids}` on load
and `sh_room_join` / `sh_room_leave` / `sh_room_update` events after that (`room.channels[0]`
is the channel, `room.participants` the list).

### Rules (run by each client for itself only)

1. **Channel area:** on entering, if `<C>` has an active huddle, join it. Otherwise, if another
   user is in the area, start one (`rooms.join` starts or joins). Alone and no huddle: do nothing;
   when someone else enters, they start it.
2. **Personal area:** same, with the zone's pool channel. If no claim exists, the starter picks
   the first pool channel with no active huddle and no claim, posts the `HUDDLE:` claim, then
   joins. Race: two claims for the same pool channel, the older `ts` wins and the other client
   re-picks.
3. **Proximity group:** if any member of my group is already in a huddle, join that huddle
   (when members are in different huddles, join the one with the most participants, so merging
   groups converge). Otherwise only the member with the lowest user ID starts one (pool claim as
   above); the others join when they see its `sh_room_join`.
4. **Leaving:** on leaving the zone, leave the huddle. Slack allows one huddle at a time, so
   switching zones is leave then join.
5. **Ending:** when the last participant leaves a pool huddle, that client deletes the
   `HUDDLE:` claim. Clients also ignore claims whose channel has had no active huddle for 60 s.
6. Debounce zone changes by about 500 ms so walking through an area doesn't join it.

Private channels can't be joined by non-members: draw such channel areas as locked and skip rule 1.

### Joining and leaving inside the page (R8)

What the recordings show: `rooms.join {channel_id, regions, multidevice:false}` returns a full
Amazon Chime meeting + attendee. Leaving has **no** HTTP call: the client closes the Chime
signaling socket and the `RTCPeerConnection`, and Slack then broadcasts `sh_room_leave`.

Two ways to drive it; Phase 0 picks one:

- **A. Native Slack huddle (preferred if it works).** Trigger Slack's own join, so its huddle
  UI (in-page huddle bar and controls) runs as normal. Ways to trigger, in order: Slack's
  internal join action reached through its webpack module registry; or route to the channel
  internally, send Slack's huddle shortcut (Ctrl+Shift+H), and restore the map view. Leave the
  same way. Must confirm the huddle controls stay visible while the map view is mounted.
- **B. Own Chime client.** Call `rooms.join` ourselves and connect with `amazon-chime-sdk-js`
  (`new MeetingSessionConfiguration(meeting, attendee)`). We own the huddle UI (mute, deafen,
  participants, screenshare later), drawn as a bar in the map view. Bonus: per-participant
  volume by distance. Risk: Slack's own client also sees us in the huddle and may show
  "joined on another device"; Slack-specific Chime behavior (`free_willy`) may need workarounds.

Both stay in the same tab, so R8 holds either way.

## 8. Phases

| Phase | Scope | Done when |
|-------|-------|-----------|
| 0. Spikes | (a) inject a rail button and swap the main view; (b) huddle join/leave via path A, then B, without leaving the map view; (c) token read; (d) WebSocket hook + presence union; (e) can a non-member join a public channel's huddle? | Decision on A vs B written into this doc |
| 1. Skeleton | MV3 manifest, both scripts, `api()`, event bus, Makefile | Logs live `message_changed` and `presence_change` from the page |
| 2. State | Protocol parse/serialize, store, bootstrap of channels, first-use area | Unit tests for parsing, LWW and area validation pass; two browsers see each other's messages |
| 3. Map view | Sidebar item, canvas, camera, minimap, avatars, areas | Map shows all online users at their `MAP` positions |
| 4. Movement | Keys, click, A*, send/replay, interpolation | Two browsers see each other walk smoothly |
| 5. Edit mode | Pencil, move own area, add/edit/delete channel areas | Edits show up for other users live |
| 6. Huddles | Zones, proximity groups, pool claims, join/leave driver | All R6/R7 cases in the test matrix below pass with 3 accounts |
| 7. Polish | Settings (mute state channel, show away users), error toasts, reconnect handling, selector self-check | Survives a Slack reload and a WebSocket reconnect |
| Future | Items/scenario editor (R9) | see below |

### Huddle test matrix (manual, 3 accounts)

1. A and B walk within 2 tiles: one huddle in a pool channel, both in it.
2. C walks up to them: C joins the same huddle.
3. A walks away (> 4 tiles): A leaves; B and C stay.
4. Two pairs in separate huddles merge: everyone ends up in the bigger one.
5. A enters B's personal area while B is there: huddle starts; C entering joins it.
6. A enters a channel area alone: nothing. B enters: huddle in that channel.
7. A channel area already has a huddle started from normal Slack: entering joins it.
8. Last person leaves a pool huddle: claim is deleted, pool channel is reused later.

## 9. Future: items (R9)

- Items are `ITEM:<uuid> <type> <x>,<y>[,<w>,<h>] [props]` messages with the same
  newest-wins rule as channel areas, plus tombstones for deletion.
- Blocking items (walls, desks) mark tiles unwalkable for A*; this is why pathfinding must
  already support obstacles.
- If the message count grows too big, move the scenario into a JSON file or canvas in the
  state channel, edited with optimistic locking (re-read, apply, write), and keep messages only
  for positions.

## 10. Risks

| Risk | Mitigation |
|------|-----------|
| Slack changes DOM or internal APIs | Selectors by role/aria-label; one module per Slack touchpoint; startup self-check that disables features with a clear message |
| Rate limits on `chat.update` | Target-based movement sync, throttled keyboard sync, back-off on `ratelimited` |
| Intercepting `presence_sub` breaks Slack presence | Union, never replace; spike 0(d) verifies Slack's own presence still updates |
| Huddle join path A not reachable | Path B (own Chime client) |
| Concurrent edits to areas and claims | Newest-wins or oldest-wins rules above, clients converge from the same message log |
| Pool channel "A huddle started" messages | Expected; users mute the pool channels |
| Slack ToS (automating the web client) | Internal use in own workspace only; not published on the Chrome Web Store |
