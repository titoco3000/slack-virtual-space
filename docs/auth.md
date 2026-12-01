# Auth in the web client

- Every `/api/*` call sends `token=xoxc-...` as a multipart form field (`edgeapi` calls send it
  in the JSON body). The xoxc token only works together with the `d` session cookie
  (`xoxd-...`) on `*.slack.com`.
- A content script on `app.slack.com` gets both for free: the cookie is sent automatically on
  same-origin requests, and the token is in `localStorage["localConfig_v2"]`
  (`teams[<team_id>].token`). *Not confirmed in this recording; verify before relying on it.*
- CORS (checked 2026-12-01 in the browser): `<workspace>.slack.com/api/*` only allows a
  credentialed request from `app.slack.com` when the URL has **`_x_gantry=true`**. Without it the
  response is `Access-Control-Allow-Origin: *`: a credentialed request fails ("Failed to fetch")
  and one without cookies gets `invalid_auth`, since the xoxc token needs the `d` cookie. Slack's
  own client uses XHR with `withCredentials = true` and that query param.
  `edgeapi.slack.com` always allows credentials for `https://app.slack.com`.
- Workspace API host: `https://<workspace>.slack.com/api/<method>`. Requests also carry
  `slack_route=<team_id>` and `_x_*` tracing params (`_x_reason`, `_x_mode=online`,
  `_x_app_name=client`, `_x_sonic=true`). They look optional for most methods; untested.
- WebSocket URL from `client.getWebSocketURL`:
  `{"primary_websocket_url":"wss://wss-primary.slack.com/","fallback_websocket_url":"wss://wss-backup.slack.com/","ttl_seconds":604800,"routing_context":"<team_id>-1"}`.
  Connect with `?token=<xoxc>&...&gateway_server=<team_id>-1&batch_presence_aware=1`.

## Handling the recordings

The raw recording (`output/logs/*/api-bodies.md`) contains the **unredacted xoxc token**
and `output/profile/` holds the browser profile with the session cookie. Together they are
a working login to the workspace. Never commit or share `output/`; sign out of that
browser profile to revoke the session after recording.
