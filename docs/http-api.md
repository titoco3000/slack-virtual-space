# Internal HTTP API

Two hosts:
- `https://<workspace>.slack.com/api/<method>`: classic API. POST, `multipart/form-data`, `token` field.
- `https://edgeapi.slack.com/cache/<team_id>/<path>`: cached lookups. POST, JSON body with `token`.

Responses are JSON with `"ok": true|false`.

## Relevant to this project

### `conversations.history` (read the state channel)
Params seen: `channel`, `limit`, `oldest`, `inclusive`, `no_user_profile`,
`include_pin_count`, `cached_latest_updates` (JSON map ts to ts; lets the server return
`unchanged_messages` instead of bodies).

```json
{"ok":true,"latest_updates":{},"unchanged_messages":["1796146075.647369"],"oldest":"1796146075.647369","messages":[],"has_more":false}
```

### `chat.postMessage` / `chat.update` (write position)
Recorded 2026-12-01T18-19. `chat.postMessage` fields: `channel`, `ts` (client placeholder),
`type=message`, `client_msg_id` (uuid), `blocks` (rich_text), `unfurl=[]`,
`_x_reason=webapp_message_send`. No `text` field; the server derives it from `blocks`.

```json
{"ok":true,"channel":"C0CNEVC1JAJ","ts":"1796149209.682469","message":{"user":"U073UCS51V5","text":"MAP123,321","client_msg_id":"97f8...","blocks":[...]}}
```

`chat.update` fields: `channel`, `ts` (original message), `blocks`, `skip_dlp_user_warning=false`,
`_x_reason=saveMessageEdit`. Response has `text` and `message.edited {user, ts}`; `ts` is unchanged.

Blocks shape for a plain line:
```json
[{"type":"rich_text","elements":[{"type":"rich_text_section","elements":[{"type":"text","text":"MAP123,32"}]}]}]
```

### `conversations.validateName`, `conversations.create`, `conversations.archive`
- `validateName {name, team_id}` returns `{"ok":true,"channel_name":"temp"}`.
- `create {name, validate_name:true, is_private, team_id}` returns `channel {id, name, is_private, ...}`.
  Followed by WS `channel_joined`, `member_joined_channel`, `message` subtype `channel_join`.
- `archive {channel}` returns `{"ok":true}`; WS `group_archive` (private) and `channel_archive` message.

### `edgeapi users/info`
```json
{"token":"<xoxc>","check_interaction":true,"include_profile_only_users":true,"updated_ids":{"U123":0}}
```
`updated_ids` maps user ID to last-known `updated` timestamp; `0` forces a full fetch. Returns
`results[]` with `real_name`, `profile.display_name`, `profile.image_24..512`, `color`,
`profile.huddle_state`. Use for avatars and names.

### `edgeapi users/list`, `users/search`, `channels/info`, `channels/membership`
Same pattern (`updated_ids` or a query). `channels/info` also returns `failed_ids` and
`member_channels`.

### `edgeapi huddles/info`
```json
{"token":"<xoxc>","channel_ids":["D07SLR76NF8"]}
```
```json
{"huddles":[{"call_id":"R0CNAC8DJ75","channel_id":"D07SLR76NF8","active_members":[],"dropped_members":[],"thread_root_ts":"1796147491.498329","created_by":"U073UCS51V5","start_date":1796147491,"is_private":true}],"ok":true}
```
Use to show who is in each area's huddle on load. `active_members` is the participant list.

### `edgeapi huddles/list`
`{"token":"<xoxc>"}` returns all active huddles visible to the user.

### `rooms.join`, `huddles.get`, `huddles.history`
See [huddles.md](huddles.md).

### `users.profile.set`
Client sends `profile={"huddle_state_expiration_ts":...}` periodically during a huddle. Not
needed by us, but shows profile is writable; an alternative store for position (custom
profile field) if messages turn out noisy.

## Noise (ignore)
`megaphone.*`, `visits.*`, `screenhero.rooms.proxyLogs` (call telemetry), `client.counts`,
`users.interactions.*`, `files.*`, `search.autocomplete.*`, `experiments.*`, analytics hosts
(`slackb.com`, contentsquare, linkedin, reddit, demandbase).

## Full endpoint count in the recording
See `output/logs/2026-12-01T17-46-20-628Z/http.tsv`. Regenerate the list with:

```sh
awk -F'\t' 'NR>1 && $8 ~ /\/api\//{u=$8; sub(/\?.*/,"",u); sub(/^https:\/\/[^\/]+\/api\//,"",u); print u}' http.tsv | sort | uniq -c | sort -rn
```
