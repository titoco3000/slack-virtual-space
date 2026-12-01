# Recording

```sh
bunx github:titoco3000/web-client-recorder --website https://app.slack.com/client/TGB0XN7UG/D09L9SW0NNT
```

Writes to `output/`:
| Path | Content |
|------|---------|
| `output/profile/` | Chromium profile (keeps you logged in). **Contains the session cookie.** |
| `output/logs/<iso-time>/http.tsv` | Every request: time, method, status, type, mime, size, url |
| `output/logs/<iso-time>/api-bodies.md` | Request and response bodies of API calls. **Contains the xoxc token unredacted.** |
| `output/logs/<iso-time>/ws/INDEX.tsv` | One line per WebSocket, frame count, URL (token redacted) |
| `output/logs/<iso-time>/ws/NN-<host>.txt` | Frames, `time IN/OUT payload`. Binary frames shown as `MP <size>` |
| `output/logs/<iso-time>/rtc.txt` | `getUserMedia` and `RTCPeerConnection` calls |
| `output/logs/<iso-time>/assets.tsv` | Static assets (empty in this run) |

Times are seconds since the recorder started.

## Recorded so far (2026-12-01)
- `17-46-20`: boot, channel browsing, DM huddle with a second user (join, screenshare,
  recording, leave), channel huddle start.
- `18-19-54`: post `MAP123,321` in `C0CNEVC1JAJ`, edit it to `MAP123,32`, create and archive
  private channel `temp`, start a huddle in `C0CNEVC1JAJ`, leave it.

## Still to record
1. Join an already-running channel huddle (not start one), as a second user.
2. Join a public channel's huddle as a non-member.
3. Set yourself away/active: check the outgoing presence calls (`users.setPresence`?).
4. Delete a message (`chat.delete` params, `message_deleted` frame).
5. Start a huddle with the Ctrl+Shift+H shortcut (for join path A in the plan).
