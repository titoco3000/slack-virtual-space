# Slack Virtual Space

A chrome extension to better ultilize Slack's 'Huddles'. 

Adds a game-like map that users can use to move between huddles, creating a virtual office. All communication and synchronization uses Slack's systems.

First run in a workspace creates `#virtual-space`, the state channel (if nobody has yet). Mute
it; the extension writes positions and areas there. No other channels are created: proximity
and personal-area huddles happen in DMs.


## Development

```sh
make install   # dependencies
make run       # rebuild dist/ on change
make test      # unit tests (protocol, store, pathfinding, huddle rules, motion)
make zip       # dist/ as a zip for teammates
```

Load `dist/` in `chrome://extensions` (Developer mode, Load unpacked), then open
`https://app.slack.com/client/...`. A **Map** item appears in the left rail.

Slack's API was reverse-engineered using this command:

    bunx github:titoco3000/web-client-recorder --website https://app.slack.com/client/TGB0XN7UG/D09L9SW0NNT


