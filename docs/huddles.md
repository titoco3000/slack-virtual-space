# Huddles

Recorded flow: start a huddle in a DM (`D07SLR76NF8`), other user joins, screenshare,
recording, leave; then a second huddle in a channel (`C047W1F2XD0`).

## Join / start: `POST /api/rooms.join`
Form fields:
| Field | Value |
|-------|-------|
| `token` | xoxc |
| `channel_id` | channel, DM or group DM ID |
| `regions` | `sa-east-1` (client's media region) |
| `multidevice` | `false` |
| `_x_reason` | `calls-api/joinRoom` |

Same call starts a huddle if none is active. Response (trimmed):
```json
{"ok":true,
 "call":{
   "call_id":"R0CNAC8DJ75",
   "free_willy":{
     "meeting":{
       "MeetingId":"2cafbdd5-...","MediaRegion":"sa-east-1",
       "ExternalMeetingId":"<team>-<call_id>-<user>",
       "MediaPlacement":{
         "AudioHostUrl":"....k.m1.se1.app.chime.aws:3478",
         "AudioFallbackUrl":"wss://wss.k.m1.se1.app.chime.aws:443/calls/<MeetingId>",
         "SignalingUrl":"wss://signal.z1.se1.m.chime.aws/control/<MeetingId>",
         "TurnControlUrl":"https://....meetings.chime.aws/v2/turn_sessions",
         "ScreenSharingUrl":"wss://bitpw.m1.se1.app.chime.aws:443/v2/screen/<MeetingId>",
         "EventIngestionUrl":"https://data.svc.ue1.ingest.chime.aws/v1/client-events"}},
     "attendee":{"AttendeeId":"...","ExternalUserId":"<team>-<call_id>-<user>","JoinToken":"...",
       "Capabilities":{"Audio":"SendReceive","Video":"SendReceive","Content":"SendReceive"}}}},
 "huddle":{"id":"R0CNAC8DJ75","channels":["D07SLR76NF8"],"huddle_link":"https://app.slack.com/huddle/<team>/<channel>",
   "thread_root_ts":"1796147491.498329","participants":[],"has_ended":false}}
```

`meeting` + `attendee` match the shape `amazon-chime-sdk-js` takes in
`new MeetingSessionConfiguration(meeting, attendee)`, so an own client could likely join
the media directly. Untested.

## Media
- Signaling: WebSocket to `SignalingUrl`, binary protobuf frames (Chime control protocol v3,
  `X-Amzn-Version=3.33.0`). Recorded only as frame sizes (`ws/02..04-signal.*.txt`).
- WebRTC: `rtc.txt` logs `getUserMedia` and `RTCPeerConnection` calls. ICE is
  `iceTransportPolicy: "relay"` through `turn:ice.z1.se1.m.chime.aws` (ports 3478/udp,
  22466/udp, 443/tcp TURNS). Credentials come from `TurnControlUrl`.
- Leaving has no Slack HTTP call (confirmed by the 2026-12-01T18-19 recording, Leave button).
  The client sends a few signaling frames, closes the signaling socket and `pc.close()`; about
  0.5 s later Slack broadcasts `sh_room_leave` with `participants: []`. The huddle is not
  marked ended at that point (`has_ended: false`, `date_end: 0`).
- During a huddle the client calls `users.profile.set {huddle_state_expiration_ts}` and
  `screenhero.rooms.proxyMeetingEvents` (join timing telemetry).

## Invites and knocks (recorded 2026-12-01T20-13)
- Answer a ring: `rooms.inviteResponse {response: joining_soon|decline, channel_id, room_id}`
  returns `{ok}`. `huddle_invite` already carries the Chime meeting + attendee, so joining is
  connecting with those (the client also calls `rooms.join` for DMs it's in).
- Knock: `huddles.knock {channel_id}` returns `{ok, is_huddle_active}`. Host gets `room_update`
  with `knocking_users`; the knocker gets `knock_status: "pending"`, then `"accepted"` with
  `free_willy`.
- Approve: `huddles.knockResponse {response: accept|decline, user_id, huddle_id}`.
- Link: `rooms.getLink {channel_id}` returns `https://app.slack.com/huddle/<team>/<channel>`.
- Chime `ExternalUserId` is `<team>-<room>-<user>`, sometimes with a `-<n>` suffix.

## Other huddle calls
- `huddles.get {huddle_id}`: same `huddle` object, plus `pending_invitees`.
- `huddles.history {limit}`: past huddles.
- `huddles.listBackgrounds`, `huddles.recording.start`, `huddles.recording.auditLog`: not needed.
- `edgeapi huddles/info {channel_ids}`: active huddle per channel with `active_members`.

## `room` object (WS events)
Fields worth reading: `id`, `channels`, `participants`, `participant_history`,
`participants_events[<user>].{joined,camera_on,screenshare_on}`, `is_dm_call`, `has_ended`,
`date_start`, `date_end`, `thread_root_ts`, `media_backend_type` (`free_willy`),
`call_family` (`huddle`).

## For the map
- Area to huddle: area owns a channel ID; entering calls `rooms.join {channel_id}` (or clicks
  Slack's own huddle button); show `participants` from `sh_room_*` events inside the area.
- DM huddles ring the other person (`pending_invitees`). Others get in by knocking.
