# Skywatch

A desktop app for macOS, Windows and Linux that monitors a Starlink kit and
records its history on the machine it runs on. No server, no account, nothing
leaves the computer.

Download it from **https://shamal-iroshan.github.io/Skywatch/**.

- `src/` — the React dashboard.
- `core/` — host-agnostic logic: gRPC-web transport, dish/router client, router
  address discovery, telemetry decoding, alert engine, data-meter rules.
- `collector/` — the history recorder (the "historian"). The app runs it inside
  its own process and keeps it running in the menu bar or tray after the window
  closes.
- `electron/` — the desktop shell: window, tray, notifications, login item,
  the `app://` protocol that carries dish and router calls, and the keychain
  for the optional Starlink account session.
- `cloud/` — the optional starlink.com account client.
- `dev/` — the Vite dev server's router and cloud proxies, for UI work in a tab.
- `public/dish.protoset` — the device API schema dumped from the dish's gRPC
  reflection service.

The computer must be on the Starlink LAN: the app reaches the dish at
`192.168.100.1:9201` and the router at `192.168.1.1:9001` directly.

## Build an installer

```
npm ci
npm run pack:mac      # on a Mac: release/Skywatch-<version>-{arm64,x64}.dmg
npm run pack:win      # release/Skywatch-<version>-{x64,arm64}.exe
npm run pack:linux    # release/Skywatch-<version>-{x64,arm64}.{AppImage,deb}
```

Each is built on its own platform. Builds are unsigned: macOS asks you to allow
the app once under System Settings › Privacy & Security, Windows shows a
one-off "unknown publisher" prompt. The Mac build is ad-hoc signed so it can
post notifications.

### Publish a release

Pushing a version tag builds all three platforms on GitHub Actions and attaches
the installers to a new GitHub release:

```
npm version 1.1.0 --no-git-tag-version   # bump package.json, then commit it
git tag v1.1.0
git push origin main v1.1.0
```

On first run the app sets itself to start at login and keeps recording with the
window closed. Quit it from the tray or menu bar icon.

Recorded history lives in the app's data folder: `~/Library/Application
Support/Skywatch` on macOS, `%APPDATA%\Skywatch` on Windows,
`~/.config/Skywatch` on Linux.

### Linux notes

- Start-at-login is an entry in `~/.config/autostart`, written and removed by
  the tray's "Start at login" toggle.
- The tray icon needs an AppIndicator-capable shell. KDE, XFCE and Cinnamon
  have one; on stock GNOME install the AppIndicator extension, or the app runs
  without a tray icon and is quit by closing it from a terminal.
- Desktop notifications use the session's notification service.

## Develop

```
npm ci
npm run dev:electron      # desktop app against a Vite dev server (Mac; uses sips for the icon)
npm run dev:electron:win  # same on Windows or Linux
npm run dev               # the dashboard alone in a browser tab on :5173
npm run historian         # a standalone recorder on :8088, which `npm run dev` proxies to
```

Checks: `npm run typecheck`, `npm run lint`, `npm test`. The browser test
project needs `npx playwright install chromium` once.

The app icon is generated from `build/icon.svg` by `npm run make:icon`.

## Hardware safety

The router is a small embedded box and has rebooted under ordinary polling
load. Never call or poll its `get_ping` (field 1009); router ping success
comes from `get_status`'s `popPingDropRate5m`. Do not add a new poll against
the router: reuse the 5s status feed in the browser and the recorder's polls.
Measured API behaviour is in `LOCAL-API.md`.

## Website

The download page lives in `site/` as plain HTML, CSS and JavaScript. Any change
to it is published to GitHub Pages by `.github/workflows/pages.yml`. It reads the
latest release from the GitHub API in the browser, so a new app release shows up
there without redeploying.

## Support

If Skywatch is useful to you, [star it on GitHub](https://github.com/shamal-iroshan/Skywatch)
or [buy me a coffee on Ko-fi](https://ko-fi.com/shamaliroshan).

## Licence

MIT, see `LICENSE`. This project is not affiliated with SpaceX or Starlink.
