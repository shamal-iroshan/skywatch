# Recorder ("historian")

Records the dish's and router's history so the dashboard can show more than the
devices themselves keep: energy, latency, outages, alerts, per-device traffic and
data allowances. Runs inside the desktop app; for development it can run on its
own:

```
npm run historian        # API on http://localhost:8088, data in collector/data
```

The Electron app and the dev server set `HISTORIAN_EMBED=1`. Then the recorder
opens no port (the host calls `handleRequest` directly) and waits for `start()`.

## Layout

| Path              | What it holds                                                     |
| ----------------- | ----------------------------------------------------------------- |
| `historian.mts`   | Entry point: claims the data folder, schedules polls, public API  |
| `config.mts`      | Env settings, file paths, timings, gRPC field numbers             |
| `dataDirLock.mts` | One recorder per data folder (pidfile lock)                       |
| `devices/`        | The calls sent to the dish (`dish.mts`) and router (`router.mts`) |
| `recording/`      | Polls that turn replies into stored history                       |
| `meters/`         | Data allowances: rule requests, enforcement, announcements        |
| `http/api.mts`    | The `/api` routes                                                 |
| `stores/`         | The files on disk (NDJSON logs and JSON snapshots)                |

## Polling

| Every  | What                                                        |
| ------ | ----------------------------------------------------------- |
| 200 ms | Router client roster (byte counters), then allowance checks |
| 1 s    | Per-device rates written to disk                            |
| 5 s    | Alerts from both devices, dish history, router event log    |
| 1 h    | Obstruction map                                             |

The router has rebooted under polling load. Never poll `get_ping` (1009), and
don't add new router polls.

## Honesty about gaps

Energy and latency are counted only over minutes actually sampled. If the
recorder is off, those minutes have no data and every summary reports a
`coverage` fraction. Gaps up to ~15 minutes are refilled from the dish's own
ring buffer on the next poll. A longer gap is written down as a "recorder off"
episode.
