# Implementation plan

Build a Chrome extension (Manifest V3) that adds a **Map** item to the Slack web client's
sidebar. The Map view shows a 200x200 tile office with every online user and every area.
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
- **Meeting UI is ours** (`src/ui/huddle-bar.ts`), laid out after soworker's dock in Slack's dark
  palette: a card on the map that drags and snaps to eight spots or fills the map; one tile per
  person and per screen share, in an aspect-fitted gallery or pinned (large tile + scrollable
  column; a pinned tile can go fullscreen; new screen shares pin once); status line; camera, mic,
  deafen, share and leave. Camera and sharing use Chime's standard video tiles and
  content share; whether Slack's own clients show them is unverified.
- **No pool channels.** Proximity and personal-area huddles happen in DMs (section 7). The only
  channel the map creates is `#virtual-space`.
- **Third person in a DM huddle:** knocks (`huddles.knock`); the host's extension approves
  knocks from people standing in the zone (`huddles.knockResponse`). Rings (`huddle_invite`)
  carry Chime credentials, used directly after `rooms.inviteResponse joining_soon`. Recorded
  2026-12-01T20-13; see [huddles.md](huddles.md).
- Unverified assumptions to check first in a live test: token in `localConfig_v2`,
  `conversations.join`, `conversations.open` and `chat.delete` params, `is_member` in
  `channels/search` results, `message_deleted` event shape, tab rail selectors, and whether
  Slack shows our Chime session as a second device.

## 1. Requirements

| # | Requirement |
|---|-------------|
| R1 | New sidebar item **Map**. Clicking it replaces the main view, like Home or Activity do. |
| R2 | Map shows all online users (avatars) and all areas on a 200x200 tile grid. |
| R3 | Each user gets a free 5x5 area on first use, as close to the map center as possible. |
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
      ├─ state/      message protocol, store (positions, areas)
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

One channel: `#virtual-space` (public, muted by users) holds positions and areas. Found by name
on startup (`edgeapi channels/search`); the first user creates it (`conversations.create`).
Channel areas use their real channel. Nothing else is created.

### Messages (one line, posted as the user; sent as a `rich_text` block like the web client does, read back from `text`)

| Message | Meaning | Owner | Update rule |
|---------|---------|-------|-------------|
| `MAP<x>,<y>` | Position | each user, exactly one | `chat.update` the same message |
| `MAP<x>,<y>><tx>,<ty>` | Position + walk target (older clients; read only) | same message | same |
| `...@<D/G/C id>` | Suffix: in this map huddle | same message | updated on join/leave |
| `...@busy` | Suffix: in a huddle started outside the map | same message | same |
| `AREA:<U id> <x>,<y>,5,5` | User's personal area | that user | `chat.update` |
| `AREA:<C id> <x>,<y>,<w>,<h>` | Channel area | whoever last edited it | new message; newest `ts` per key wins |
| `TMPMAP:<U id> <x>,<y>` | Position of an online member who never opened the map | any map user | new message; newest wins |
| `TMPAREA:<U id> <x>,<y>,5,5` | Their temporary personal area | any map user | new message; newest wins |
| `ITEM:<uuid> ...` (future) | Map item | last editor | same as channel areas |

The huddle suffix is needed because a huddle in a DM is invisible to everyone outside that DM.

Rules:
- One `MAP` and one personal `AREA` message per user. Find them on load by author; create if
  missing (the recording confirms `chat.postMessage` with `blocks` and `chat.update` keeping `ts`).
- Channel areas can be edited by anyone, but `chat.update` only works on your own messages,
  so an edit posts a new `AREA:<C id>` message. The newest message for that key wins.
  The editor deletes their own older copies to keep history small.
- **Temporary users:** online full members (no bots, guests or deactivated accounts, from
  `users.list`) without a `MAP` get a `TMPAREA` and a `TMPMAP` at its center, written by one
  client: the lowest user ID among online map users. Anyone can move a temporary area in edit
  mode; the avatar moves with it while the user has no `MAP`. The user's own `MAP`/`AREA` always
  replace them, and on first use the extension keeps the temporary spot. In the huddle rules
  temporary users count as zone members but never act: a map user starts the DM huddle and
  Slack rings them as a normal huddle call. They never host and don't start channel huddles.
- Parse with a strict regex; ignore anything else in the channel. Slack escapes `>` as `&gt;`.
- On load: page through `conversations.history` of `#virtual-space` (limit 200).
- Live: apply `message` (new), `message_changed` (key is `message.ts`) and `message_deleted`.

### Write rate

Message edits are rate-limited (public `chat.update` is Tier 3, about 50 per minute; the web
client's limit is unknown). Movement sends:
- On click-to-walk: one update with the destination only (`MAP tx,ty`), as if teleported. Other
  clients walk the avatar there from where they last saw it, so no updates are needed while
  walking.
- On keyboard walk: an update at most every 1.5 s while moving, and one on stop.
- Other clients interpolate between received positions.

## 4. Map view and sidebar (R1, R2)

- Inject a **Map** button into Slack's left tab rail (next to Home, DMs, Activity). Find the
  rail by role/aria-label rather than class names; re-inject on `MutationObserver` when Slack
  re-renders.
- Clicking it fills Slack's two panels like a native tab: a people list over the sidebar panel
  (`.p-view_contents--sidebar`) and the map over the primary panel
  (`.p-view_contents--primary`). Our elements are laid over the panels (not rendered inside
  Slack's React tree) and follow their size every frame while open. Slack's own active-tab
  highlight is hidden while the map is open. Any other rail item closes the map.
- Map rendering: Canvas 2D, tile size 24 px at zoom 1 (map = 24000 px), so draw only visible
  tiles. Camera follows own avatar; mouse wheel zooms (0.25x to 2x); a minimap in a corner
  shows the full 200x200 with areas and avatars.
- Layers: floor grid, areas (personal: owner's color + name; channel: `#name` label + member
  count), huddle indicators (pulsing outline when a zone has an active huddle, with participant
  faces), avatars (`image_48` from `edgeapi users/info`, name on hover), own path preview.
- Only users with `presence: active` are drawn; away users are hidden (option: show greyed).

## 5. Personal areas and edit mode (R3, R4)

- **First use:** if the user has no `AREA:<U id>` message, pick the free 5x5 rectangle closest
  to the map center (rings of growing distance, random among the nearest ring). Post it. If two users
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
- **Click:** A* on the 200x200 grid, 8-directional, binary-heap open set. No obstacles yet,
  so paths are near-straight; walls/items later become blocked tiles. Cap the search (e.g.
  200k nodes) and fall back to a straight line.
- Avatars do not block each other. Area borders are walkable.
- Pathfinding is deterministic (fixed tie-breaking), so clients animate the same walk.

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

| Zone | Huddle |
|------|--------|
| `channel:<C>` | the channel's own huddle |
| `area:<U>`, `group` | a DM (or group DM) huddle whose participants are all in the zone |

Known huddles = what Slack shows us (`sh_room_*`, `edgeapi huddles/info` for channel areas)
plus what map users announce with the `@<channel>` suffix. A huddle with a participant outside
the zone belongs to someone else's conversation and is ignored.

### Rules (run by each client for itself only)

1. **Channel area:** if the channel has a huddle, join it (`rooms.join`). Otherwise, if another
   (non-busy) user is in the area, `rooms.join` starts it; if two race, the second just joins.
2. **Personal area or proximity group, huddle exists:** join it. In a DM you're a member of,
   `rooms.join` works. Otherwise the client knocks (at most every 20 s) and joins with the
   credentials in the `knock_status: "accepted"` event. A ring for the huddle is used the same way.
3. **Huddle exists and I'm its host** (lowest user ID among participants): approve knocks from
   users standing in my zone. Other knocks are left to Slack's own UI.
4. **No huddle yet:** the lowest user ID among the free zone members opens the DM with the
   second lowest (`conversations.open`) and starts a huddle there. Starting a DM huddle rings
   the other person (`pending_invitees` in the recording); their extension sees the `@D…`
   suffix and joins with `rooms.join`.
5. **Busy users** (`@busy`: in a normal Slack huddle) are never rung, and a user in
   such a huddle is never moved by the map.
6. **Leaving:** on leaving the zone, leave. The huddle lives on in the DM for whoever stays.
7. **Groups merging:** join the biggest zone huddle (knocking if needed).
8. **Hang up** leaves and walks to the user's desk if nobody else is there, else to the nearest
   empty spot (outside areas, farther than 4 tiles from everyone). If they stay in the zone
   anyway, auto-join is suppressed until they change zone. Zone changes are
   debounced by 500 ms.
9. **Arrival only:** the rules use where people are headed, not where their avatar is drawn,
   and a client acts only once its own avatar stops. Walking through an area on the way
   somewhere else never starts or ends a huddle.

Private channels can't be joined by non-members: such channel areas are drawn locked.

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
| 6. Huddles | Zones, proximity groups, DM huddles, invites, join/leave driver | Test matrix cases 1-6 pass with 2 accounts; 7-8 after the invite recording |
| 7. Polish | Settings (mute state channel, show away users), error toasts, reconnect handling, selector self-check | Survives a Slack reload and a WebSocket reconnect |
| Future | Items/scenario editor (R9) | see below |

### Huddle test matrix (manual)

With 2 accounts:
1. A and B walk within 2 tiles: A (lower ID) starts a huddle in the A–B DM, B joins.
2. A walks away (> 4 tiles): A leaves; B stays alone in it, then leaves when A is gone.
3. A enters B's personal area while B is there: same DM huddle.
4. A enters a channel area alone: nothing. B enters: huddle in that channel.
5. A channel area already has a huddle started from normal Slack: entering joins it.
6. B is in a normal Slack huddle (`@busy`): A walking up to B does nothing.

Needs 3 accounts:
7. C walks up to A and B: C knocks, A approves, C joins.
8. Two pairs in separate huddles merge: everyone ends up in the bigger one.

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
| Concurrent edits to areas | Newest-wins and first-come rules above, clients converge from the same message log |
| "A huddle started" messages in DMs | Expected; one per huddle, in the DM of the two people who started it |
| Invites and DM rings also ring Slack desktop/mobile | Only the extension tab auto-accepts; other devices will buzz |
| Slack ToS (automating the web client) | Internal use in own workspace only; not published on the Chrome Web Store |
