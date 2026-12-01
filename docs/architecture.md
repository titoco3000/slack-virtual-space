# Architecture: extension, Slack app, or Electron?

## What the product needs

| Need | How |
|------|-----|
| Draw users on a 2D map | Any web UI |
| Know who is online | Presence (`presence_sub` / `presence_change`, or public `users.getPresence`) |
| Store positions / claimed areas | One message per user in a state channel, e.g. `MAP12,412` |
| Realtime position updates | `message_changed` events on that channel |
| Walk into an area and talk | Join the huddle of the channel that owns the area |

## Option 1: official Slack app (public Web API + Socket Mode)

Works for:
- Reading/writing the state channel (`chat.postMessage`, `chat.update`, `conversations.history`).
  With a **user token** (`xoxp`, scope `chat:write`) the message is posted as the user, which
  matches the "message by Tito" design.
- Presence (`users.getPresence`, `presence_sub` over Socket Mode/RTM is limited for new apps).
- Huddle status: `user_huddle_changed` event, `huddle_state` in the profile.

Does **not** work for:
- Starting or joining a huddle. No public huddle API exists. The best an official app can do is
  open the `huddle_link` (`https://app.slack.com/huddle/<team>/<channel>`), which switches the
  user to the real Slack client.

Verdict: viable for a "map that launches huddles" in a separate page. Needs workspace admin
approval to install. The map and the call live in different windows.

## Option 2: Chrome extension on `app.slack.com` (recommended)

A Manifest V3 extension with a content script on `https://app.slack.com/*`:
- Runs in the real Slack page, so it reuses the logged-in session (xoxc token + `d` cookie,
  see [auth.md](auth.md)). No app install, no admin approval.
- Calls internal endpoints same-origin: `chat.update` on the state channel, `rooms.join` to
  enter an area's huddle. Or just drives Slack's own UI (click the huddle button) for the
  join, which is less fragile than calling `rooms.join` and wiring Chime yourself.
- Renders the map as an injected panel (or a side panel via `chrome.sidePanel`).
- Listens to realtime events. Two choices:
  - open its own WebSocket to `wss-primary.slack.com` with the token (simple, duplicate connection), or
  - hook the page's `WebSocket` from a `world: "MAIN"` script to observe Slack's own frames.

Risks: uses undocumented APIs, Slack changes them without notice; against Slack's ToS
for automated use of the web client. Fine for internal use in your own workspace; not
something to publish on the Chrome Web Store under Slack's name.

## Option 3: Electron app loading `app.slack.com`

Same capabilities as the extension (load Slack in a `BrowserView`, inject a preload script).
Only gain: no extension install, one-click binary. Cost: you ship and update a browser, OAuth/
SSO login flows inside Electron can break, and Slack may flag the user agent. Not needed
unless users refuse to install an extension.

## Option 4: fully custom client (own UI, own Chime connection)

Possible from the recording: `rooms.join` returns a complete Chime meeting + attendee, which
`amazon-chime-sdk-js` can join directly (see [huddles.md](huddles.md)). This would allow
proximity audio (per-user volume by distance) in your own UI. Highest effort and fragility;
the Chime control protocol is Slack-specific in places (`free_willy` backend). Keep as a
later experiment.

## Recommended design

1. Chrome extension, content script + side panel on `app.slack.com`.
2. State channel `#virtual-space-state` (private). Each user owns one message:
   `MAP<x>,<y>` (extend later, e.g. `MAP12,412|area=C0123`). Claimed areas in one pinned
   message or one message per area owner.
3. On load: `conversations.history` of the state channel, parse `MAP` messages, `presence_sub`
   for their authors, draw only `active` users.
4. On move: debounce (e.g. 500 ms after the last step) then `chat.update` own message.
   `chat.update` is rate-limited (Tier 3, about 50/min), so don't send every frame.
5. On `message_changed` in the state channel: move that avatar.
6. Entering an area: join the huddle of the area's channel (Slack UI click or `rooms.join`).
   Leaving: leave the huddle. User areas need a channel too (huddles only exist in
   channels, DMs and group DMs): a private channel per user, or a group DM.

Open question: user-owned areas. A huddle in a DM rings the other user; a per-user private
channel avoids that but needs the visitor to be a member.
