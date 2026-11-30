// Asks GitHub whether a newer Skywatch has been released, shortly after launch and
// then every few hours, for as long as the app runs (window open or not).
//
// Detection only: nothing is downloaded or installed. The installers are unsigned,
// so the user downloads the new version from the website and installs it over this
// one. One GET to GitHub's public API, carrying nothing about the user or their
// Starlink; it can be switched off in Settings › App.

import { app, net } from "electron";
import { LATEST_RELEASE_API } from "../core/projectLinks";
import { isNewerVersion, latestReleaseVersion, type UpdateState } from "../core/updateCheck";
import { preferences, setPreference } from "./preferences";

// Long enough to stay out of a busy launch; often enough that a release reaches an
// app left running in the tray the same day.
const FIRST_CHECK_DELAY_MS = 15_000;
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

let latest: string | null = null;
let firstTimer: ReturnType<typeof setTimeout> | null = null;
let interval: ReturnType<typeof setInterval> | null = null;
let onChange: ((state: UpdateState) => void) | null = null;

export function updateState(): UpdateState {
  const prefs = preferences();
  const current = app.getVersion();
  const available = prefs.checkForUpdates && latest !== null && isNewerVersion(latest, current);
  return {
    enabled: prefs.checkForUpdates,
    current,
    latest,
    available,
    skipped: available && prefs.skippedUpdateVersion === latest,
  };
}

function publish(): void {
  onChange?.(updateState());
}

async function check(): Promise<void> {
  try {
    const response = await net.fetch(LATEST_RELEASE_API, {
      headers: { Accept: "application/vnd.github+json" },
    });
    // 404 = no release yet; 403 = rate limited. Either way, try again next time.
    if (!response.ok) return;
    const version = latestReleaseVersion(await response.json());
    if (version === null || version === latest) return;
    latest = version;
    publish();
  } catch {
    // Offline or GitHub unreachable: the next scheduled check tries again.
  }
}

function clearTimers(): void {
  if (firstTimer !== null) clearTimeout(firstTimer);
  if (interval !== null) clearInterval(interval);
  firstTimer = null;
  interval = null;
}

function schedule(delayMs: number): void {
  clearTimers();
  if (!preferences().checkForUpdates) return;
  firstTimer = setTimeout(() => void check(), delayMs);
  interval = setInterval(() => void check(), CHECK_INTERVAL_MS);
}

/** Start checking; `listener` hears every change to the update state. */
export function startUpdateChecks(listener: (state: UpdateState) => void): void {
  onChange = listener;
  schedule(FIRST_CHECK_DELAY_MS);
}

/** The Settings switch. Turning it on checks right away. */
export function setUpdateChecks(on: boolean): void {
  setPreference("checkForUpdates", on);
  schedule(0);
  publish();
}

/** "Skip this version": no popup, button or tray item until a newer one appears. */
export function skipUpdate(version: string): void {
  setPreference("skippedUpdateVersion", version);
  publish();
}
