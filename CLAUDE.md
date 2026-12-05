# Skywatch — project notes for Claude

Skywatch is an Electron + React desktop app (macOS, Windows, Linux) that monitors a
Starlink dish and router over the LAN and records their history locally. No
backend, no account, no telemetry. Owner: Shamal Iroshan (GitHub `shamal-iroshan`).

- Repo: https://github.com/shamal-iroshan/skywatch (renamed to **lowercase**; use lowercase in every link)
- Download site (GitHub Pages): https://shamal-iroshan.github.io/skywatch/
- Donations: https://ko-fi.com/shamaliroshan
- Local folder is still named `dishylink-home`; that is fine, don't rename it.

## Origin and licence rules (important)

Skywatch began as a copy of **Dishylink** (MIT, © 2026 daveyhert). The owner asked for
a clean rebrand:

- `LICENSE` keeps the original MIT text and daveyhert's copyright line **verbatim**
  (MIT requires it in every copy); the owner's own copyright line sits above it. The
  installers ship it too (`extraResources` in `electron-builder.yml`).
- Do **not** reintroduce "Dishylink", the old author, their donation links, Jobmate,
  store-review or "what's new" prompts anywhere else. The only allowed mention is the
  small "Inspired by Dishylink" line in the sidebar support popover
  (`support.inspiredBy` in `en.json`).
- Sanity check (should only hit the `inspiredBy` string in `en.json`):
  `grep -rniE "dishylink|daveyhert|jobmate" --exclude-dir={node_modules,release,.git,dist,dist-electron} --exclude={package-lock.json,LICENSE,oui.json,CLAUDE.md} .`

## Layout

Skywatch has exactly two hosts: the Electron app, and a browser tab on the Vite dev
server. There is no browser extension (an old one's hooks were removed; don't add them back).

- `src/` React dashboard (Tailwind v4, radix-ui, `motion`). Entry `src/App.tsx` (composition
  only). `hooks/` data hooks (e.g. `useRouterNetwork` = LAN poll + `useClientThroughput` +
  `useAccountRouterFallback`; `useDataMeter` / `useMeterOverview`; `useDeviceAlerts` +
  `useAlertHistory`; `useHostPreference` for tray/menu-bar prefs). `lib/` non-React logic
  (`meterApi.ts`, `alertPresentation.ts`, `clientThroughputHistory.ts`, `starlinkTles.ts`,
  `vec3.ts`, …). Components by area under `components/` (network/rules split into
  `ruleWording`, `allowanceDraft`, `ruleModeDraft`, `memberCandidates`; satellite into
  `skyScene` (WebGL) + `skyPlacement` (pure maths) + `useSkyScene`).
- `core/` host-agnostic logic: gRPC-web transport, `dishClient.ts` (client; JSON shapes in
  `deviceJson.ts`, request encoding in `deviceRequest.ts`), `telemetry.ts` (+ `dishEvents.ts`,
  `telemetryAccumulator.ts`), alert engine, data-meter rules (`dataMeter.ts` re-exports
  `core/meter/*`), usage odometer `clientTotals.ts`, `calendar.ts` (local day/month/year
  boundaries), the English text catalog (`core/i18n/locales/en.json`), `projectLinks.ts`.
- `collector/` the "historian" recorder (runs inside the app; standalone via `npm run historian`).
  Entry `historian.mts`; `devices/` (dish/router calls), `recording/` (polls), `meters/`
  (data allowances), `http/api.mts` (routes), `stores/` (files). See `collector/README.md`.
- `electron/` desktop shell. `main.ts` is start-up only; `window.ts`, `tray/` (`tray.ts` menu,
  `readout.ts` throughput, `floatingWidget.ts`, `rateFormat.ts`), `notifications.ts`,
  `hostIpc.ts` (identity, links, router address, updates, account bridge), `crashGuard.ts`,
  `paths.ts`, `cloud.ts` (+ `starlinkSignIn.ts`, `cloudTiming.ts`), login item, `app://`
  protocol, keychain-backed session, preload bridge.
- `cloud/` optional starlink.com account client. Entry `starlinkCloudHandler.ts` (routes);
  `session.ts` (token refresh), `account.ts` (ids, controller router), `deviceWrites.ts`,
  `validation.ts`, `results.ts`, `cookies.ts`, `resilientFetch.ts` (Node-only CDN fallback).
- `dev/` Vite dev proxies.
- `build/` icon sources and rasters. `scripts/` icon + packaging helpers and read-only
  `probe-*.mts` device probes (they share `core/deviceRequest.ts`).
- `site/` the static download page (plain HTML/CSS/JS, no build step).
- `.github/workflows/release.yml` and `pages.yml` (see Releases / Site below).

## Code conventions (from the 2026-12 refactor)

- Production quality: behaviour-preserving changes, tests for pure logic, no dead code.
- One job per module. Pure maths/logic lives in its own `.ts` next to the component or hook
  that uses it and gets a unit test (e.g. `chartGeometry.ts`, `skyPlacement.ts`).
- Component files export only components (react-refresh lint rule); helpers go in `.ts`.
- Don't re-implement shared helpers: `core/calendar.ts` (dates), `lib/vec3.ts`,
  `hooks/useElementWidth.ts`, `hooks/useHostPreference.ts`, `core/deviceRequest.ts`.
- Comments say why, briefly; don't restate the code.

## Commands

```
npm run dev:electron     # desktop app against a Vite dev server (Mac; runs make:icon first)
npm run dev              # dashboard alone in a browser tab on :5173
npm run typecheck        # tsc -b
npm run lint             # eslint . --max-warnings 0
npm test                 # vitest (browser tests run in real Chromium via Playwright)
npm run make:icon        # rasterize build/icon.svg (macOS only: sips + iconutil)
npm run pack:mac | pack:win | pack:linux
```

Run typecheck, lint and `npx prettier --check .` before committing. Baseline is clean.

Gotcha: only one collector may own `collector/data`. If the owner's `npm run dev:electron`
is running, a second `vite` fails with `CollectorBusyError`. Don't kill their process;
reuse their dev server (default port 5173) for screenshots instead.

## Identity and persistence

- `app.setName("Skywatch")` in `electron/main.ts` decides the data folder
  (`~/Library/Application Support/Skywatch`, `%APPDATA%\Skywatch`, `~/.config/Skywatch`).
- appId `com.skywatch.app`, productName `Skywatch` (`electron-builder.yml`).
- Preload bridge is `window.skywatch` (typed in `src/vite-env.d.ts`).
- localStorage keys use the `skywatch-` prefix (`skywatch-theme` is also read by the
  inline script in `index.html`; keep them in sync).
- External links: the renderer calls `openProjectLink("repo" | "donate")`
  (`src/lib/projectLinks.ts`). Main only opens keys from `core/projectLinks.ts`, never a raw
  URL. Keep that allowlist pattern if you add links.
- Version comes from `package.json` via the `__APP_VERSION__` define in `vite.config.ts`.

## UI design system

Minimal, flat, bordered surfaces. No blur, glass or heavy shadows.

- Tokens in `src/index.css`. Dark (default): page `#0b0e13`, surface `#11161d`, hairline
  `#1f2731`, ink `#e8edf3`, **teal accent `#2dd4bf`**, download series sky blue `#38bdf8`,
  upload orange `#fb923c`, latency/power charts teal with pink secondary. Light theme
  mirrors it (page `#f3f5f8`, accent `#0d9488`). Electron `backgroundColor` matches `--page`.
- System font stack (no Google Fonts). `.pop-panel` is the flat floating-surface class.
- Cards: `rounded-lg border border-hairline bg-card px-4 py-3.5` (`ui/section-card.tsx`).
- Navigation: fixed 64px left sidebar `src/components/toolbar/Sidebar.tsx` (tooltips,
  heart support popover `SupportButton.tsx` above Settings). The old dock/rail was removed.
- Dashboard (`src/components/dashboard/DashboardView.tsx`): left column = "Live" panel
  (Download/Upload as large `StatTile size="lg"`, then a 2×2 of `size="sm"` tiles) and the
  square obstruction dome; right column = throughput chart (fixed 260px), latency + power
  side by side, events log; dish terminal facts full width at the bottom, ending with
  `HealthChecks.tsx` (every dish/router check, one verdict per device, problems always
  shown, passing ones behind "Show all checks"; logic in `deviceHealth.ts`). That list
  used to be a Status tab in the bell popover; the popover now has only Active and History.
  Throughput/latency/power cards live in `dashboard/ChartCards.tsx`: a Chart / Live switch
  on the throughput card (applies to all three; samples keep recording) and a per-card
  Analog / Digital meter style (`LiveMeter.tsx`, dial = `GaugeDial` + `lib/gaugeScale.ts`).
  Mode, styles and the 15M/1H/6H window persist via `useStoredState` (`lib/dashboardMeters.ts`,
  keys `skywatch-chart-mode`, `skywatch-meter-styles`, `skywatch-chart-window`). In Live
  mode the Live card drops Download/Upload/Latency/Power (the meters show them and open the
  same detail modals; the latency quality line moves under the latency meter), so no
  figure is shown twice; the card then keeps to its content and the obstruction card
  (`className="flex-1"`) takes the spare column height. The owner wanted
  this to look clearly different from Dishylink's layout; keep it distinct.
- Settings → App tab ends with an About row (version, GitHub, Ko-fi).
- Sky view (`satellite/SatelliteView.tsx`, opened from the Obstructions card): HUD layout,
  solid top bar (`SkyTopBar`: status chip, site popover `SkySiteButton`, controls), the WebGL
  stage, and a dock (`SkyDock`: `ObstructionStats variant="strip"`, time-lapse, key).
  Nothing floats over the sky except what is pinned to a satellite. The scene reads its
  colours from tokens on the canvas (`--page` backdrop, `--accent` beam + north + "serving",
  `--ink-*` trails/compass) in `skyScene.ts`; teal accent = serving satellite.

## Tests that pin visuals (don't break these)

- `src/browser-smoke.test.tsx`: `rounded-xl` must stay **16px** (`--radius-xl`) and
  `--color-card` must equal `--surface`. Restyle components with `rounded-lg` instead.
- `OutageLog*.test.tsx` select rows with `.thin-scroll > div`; don't wrap event rows.
- `TelemetryChart.test.tsx` counts `rect[fill="var(--status-critical)"]` and
  `rect[fill="var(--ink-muted)"]`; keep those literal fill attributes.
- The app is **English-only** (other languages were removed on purpose). UI text still goes
  through `t()` with keys in `core/i18n/locales/en.json`; don't add a language picker back.
- Keep `data-slot` / `data-tone` attributes that tests query.

## Hardware safety (from README)

Never call or poll the router's `get_ping` (field 1009), and don't add new router polls.
The router has rebooted under polling load. Reuse the existing status feed.

## Header status and tray throughput

- Connection verdict: the header says "Connection good / fair / poor" (or Connecting… /
  Dish unreachable) with the live "38 ms · 99.8% pings" beside it (hidden under 1180px).
  Thresholds live in `dashboard/connectionVerdict.ts` (fair: <98% pings or >120 ms; poor:
  <90% pings). Judged from the last minute's figures only; no new polling.
- Today card (`dashboard/TodayCard.tsx`, top of the dashboard): data used, outages,
  latency and energy since local midnight. Data/latency/energy from the recorder's `/api/usage`,
  `/api/latency?range=today` (median ping, grade, dropped %; opens the latency panel) and
  `/api/energy?range=today`; outages from `todaySummary.ts`, which counts only what
  the events log rates as an outage and merges overlapping dish/recorder spans. The
  Downtime cell was dropped on purpose (owner request); don't add it back.
- Event rows: `EventKindMark` is a tinted icon chip. Colour = kind (outage red, degraded
  **amber `--status-warn`**, info grey); icon = cause (`alerts/eventIcon.ts`). Degraded used
  to be pink `--chart-warm`, which looked the same as outage red.

- Weather: the dish alert `lowerSignalThanPredicted` ("Weather interference") also shows
  as an amber badge beside the connection status (`dashboard/WeatherStatus.tsx`, lookup in
  `dashboard/weatherAlert.ts`; add keys to `WEATHER_ALERT_KEYS` to widen it). Warnings use
  the `--status-warn` amber token, not the teal accent.
- Throughput readout (pref `menuBarThroughput`) is **macOS only**: printed beside the
  menu-bar icon via `Tray.setTitle`. Windows and Linux show just the app icon in the tray
  (an in-icon pixel-font readout shipped in 1.0.2–1.1.0 and was removed as buggy; don't
  bring it back). The tray tooltip never changes while the tray menu is open
  (`menuOpen` in `tray/tray.ts`, set by the menu's `menu-will-show`/`menu-will-close`, 60 s safety);
  Linux keeps the tooltip fixed at "Skywatch" (GNOME shows none anyway).
- Windows also keeps the old floating pill (`tray/floatingWidget.ts`) as an opt-in pref
  `throughputWidget`. `trayReadoutMigrated` carried an old Windows "on" over to it.
- Windows hides new tray icons in the overflow (^) by default; users must pin it.
- Tray menu: macOS/Windows pop it up on right-click (`popUpContextMenu`). Linux
  (AppIndicator, e.g. Ubuntu) never emits click/right-click, so there the menu is attached
  with `setContextMenu` (`setTrayMenu` in `tray/tray.ts`), and `syncLinuxTrayMenu()` must be called after
  changing any item (tick, label, visibility) or Linux keeps showing the old state.
  Before 1.0.2 the Linux tray had no menu at all.

## Update check

- `electron/updateCheck.ts` asks GitHub's `/releases/latest` (`LATEST_RELEASE_API` in
  `core/projectLinks.ts`) 15 s after launch and every 6 h; version maths in
  `core/updateCheck.ts`. Detection only: nothing is downloaded or installed (builds are
  unsigned), the user installs over the old version from the download page
  (`PROJECT_LINKS.download`, the Pages site).
- A newer release shows a popup (`shared/UpdateNotice.tsx`: Download / Later / Skip this
  version), an "Update" button in the header, a tray menu item, and one desktop
  notification per version (`notifiedUpdateVersion`). Prefs: `checkForUpdates` (Settings ›
  App switch), `skippedUpdateVersion`. Mentioned in `PRIVACY.md`.
- Runs in dev too: lower the version in `package.json` to see the popup.

## Feedback form

- `site/feedback.html` embeds a Google Form (no account needed). Connect it in
  `site/feedback.js` → `FORM.id` (from the form's share link) and `FORM.entries` (entry IDs
  of the "App version" / "Operating system" questions from a pre-filled link). With no ID
  the page shows a "coming soon" note.
- The app opens it via `openProjectLink("feedback")` (tray "Send Feedback…", Settings ›
  About); main appends `?version=…&os=macOS|Windows|Linux` via `feedbackUrl` in
  `core/projectLinks.ts`. The form's OS options must match those names exactly.
- Keep the form's "Collect email addresses" and "Limit to 1 response" off, or Google asks
  respondents to sign in.

## Icons

- Source of truth: `build/icon.svg` (open ring + dot on a `#111111` rounded square).
  Same mark in `src/assets/icons/AppLogo.tsx`, `public/favicon.svg`, `site/favicon.svg`,
  and the tray templates `build/trayTemplate*.svg`.
- `npm run make:icon` writes `build/icon.icns` (gitignored), `build/icon.png`, tray PNGs and
  the **Linux icon set `build/icons/16x16…512x512.png`, which is committed** because the
  Linux CI runner can't run `sips`. Linux needs those sizes: a lone 1024px icon made the
  start menu show a generic icon (fixed in 1.0.1).

## Releases

- Version in `package.json` (currently 1.4.0). Versioning: new features bump the middle number (1.2.0),
  fix-only releases the last (1.1.1). 1.0.2 shipped features under a patch number by mistake;
  1.1.0 corrected the line. Bump with
  `npm version X.Y.Z --no-git-tag-version`, commit, then `git tag vX.Y.Z && git push origin main vX.Y.Z`.
- `release.yml` builds mac/win/linux on tag push and publishes a GitHub release with
  generated notes. Installers are unsigned (macOS ad-hoc signed for notifications).
- Pushing a tag publishes publicly; let the owner decide when to tag.

## Site (GitHub Pages)

- `site/` deploys via `pages.yml` on pushes touching `site/**` (Pages source = GitHub Actions).
- `site/app.js` fetches `/repos/shamal-iroshan/skywatch/releases/latest` in the browser and
  wires each button to the matching asset, so new releases need no redeploy. Asset name
  patterns follow electron-builder's `Skywatch-<version>-<arch>.<ext>`.
- Screenshot is `site/skywatch-dashboard.png`. When taking screenshots, never show the
  dish device ID (terminal card), country code or uptime.
- A one-off "No artifacts named github-pages" deploy failure happened once; re-running fixed it.

## Git and working conventions

- The owner prefers **several focused commits** over one big commit (split by area).
- Pushes authenticate as the GitHub account `shamal-kumarasinghe` (a collaborator on the repo).
- Remote: `https://github.com/shamal-iroshan/skywatch.git`.
- Shell is zsh: an unquoted `$files` variable is **not** word-split; use arrays
  (`F=(a b); git add "${F[@]}"`) or `xargs`.
- macOS `sips -c` crops from the centre; crop from the top with headless Chromium instead.
- `release/` holds local build output (gitignored).
