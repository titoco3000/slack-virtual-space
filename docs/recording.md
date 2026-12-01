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

Only one machine records, so each flow is done twice with roles swapped (partner uses normal Slack):

1. **Send an invite** from inside a huddle (you invite the partner). Replaces the
   `inviteToHuddle` placeholder.
2. **Accept an invite** (partner invites you, you click Join). Confirms `acceptHuddleInvite`
   and the incoming invite event name.
3. **Knock**: ask to join a huddle in a private channel you're not in, via its link.
4. **Approve a knock**: partner asks to join your huddle, you approve.
5. **Join a DM huddle from the ring** (partner starts it in your DM).
6. Delete a message (`chat.delete` params, `message_deleted` frame).
