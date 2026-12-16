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
- `2026-12-02T17-26-19`: create a canvas, edit title and body, give the workspace write access,
  share it in a DM; a second user edits it while it's closed, then while it's open. See [canvas.md](canvas.md).
- `2026-12-16T13-52-06`: create a canvas, add, change and delete lines, give the workspace write access,
  reload and open it again. Binary responses are only logged by size; requests are complete.

## Still to record

Only one machine records, so each flow is done twice with roles swapped (partner uses normal Slack):

Recorded 2026-12-01T20-13: accept/decline an invite, knock, approve a knock, join a DM
huddle from the ring, `rooms.getLink`. The sender side of an invite showed no HTTP call; the
map doesn't need it (knocks replace it).

1. Delete a message (`chat.delete` params, `message_deleted` frame).
