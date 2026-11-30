// Is there a newer Skywatch than the one running? The version maths and the
// reading of GitHub's "latest release" answer, kept free of Electron so both are
// testable. The desktop main process does the asking (electron/updateCheck.ts).

/** What the window and tray are told about updates. */
export interface UpdateState {
  /** Whether update checks are switched on (Settings › App). */
  enabled: boolean;
  /** The running version, e.g. "1.0.1". */
  current: string;
  /** The newest published release, or null before the first answer. */
  latest: string | null;
  /** A release newer than the running one exists. */
  available: boolean;
  /** The user chose "Skip this version" for exactly `latest`. */
  skipped: boolean;
}

/** "v1.2.3" or "1.2.3" (any pre-release or build suffix ignored) as numbers. */
export function parseVersion(version: string): [number, number, number] | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(version.trim());
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** True when `candidate` is a strictly later version than `current`. */
export function isNewerVersion(candidate: string, current: string): boolean {
  const next = parseVersion(candidate);
  const now = parseVersion(current);
  if (!next || !now) return false;
  for (let index = 0; index < 3; index++) {
    if (next[index] !== now[index]) return next[index] > now[index];
  }
  return false;
}

/** The version of GitHub's /releases/latest answer, or null for anything that
 *  isn't a published, final release with a version tag. */
export function latestReleaseVersion(body: unknown): string | null {
  if (typeof body !== "object" || body === null) return null;
  const release = body as { tag_name?: unknown; draft?: unknown; prerelease?: unknown };
  if (release.draft === true || release.prerelease === true) return null;
  if (typeof release.tag_name !== "string") return null;
  const parsed = parseVersion(release.tag_name);
  return parsed ? parsed.join(".") : null;
}
