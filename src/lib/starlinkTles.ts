// Starlink orbital elements (TLEs) from CelesTrak's SpaceX-supplied set,
// cached in localStorage. CelesTrak sends no CORS headers, so the dev server
// and the desktop app fetch it through the same-origin /celestrak proxy.

const TLE_URL = "/celestrak/NORAD/elements/supplemental/sup-gp.php?FILE=starlink&FORMAT=tle";
const TLE_CACHE_KEY = "skywatch-starlink-tles";
const TLE_MAX_AGE_MS = 6 * 3_600_000;

export interface TleRecord {
  name: string;
  line1: string;
  line2: string;
}

/**
 * Which side of the fetch failed, because the two want different words in front
 * of the user: "offline" means the browser could not complete the request at
 * all, "source" means it reached CelesTrak and got back something unusable.
 * Guessing between them is how you end up telling someone with working internet
 * to check their internet.
 */
export type EphemerisFailure = "offline" | "source";

export class EphemerisError extends Error {
  constructor(
    readonly reason: EphemerisFailure,
    message: string,
  ) {
    super(message);
    this.name = "EphemerisError";
  }
}

/** The cached copy and its age, whether or not it is still fresh. */
function readCachedTles(): { text: string; fetchedAtMs: number } | null {
  try {
    const cached = localStorage.getItem(TLE_CACHE_KEY);
    if (!cached) return null;
    const parsed = JSON.parse(cached) as { fetchedAtMs: number; text: string };
    return typeof parsed.text === "string" ? parsed : null;
  } catch {
    return null; // corrupt cache — refetch
  }
}

/**
 * The Starlink orbital elements, from a cache younger than six hours or from
 * CelesTrak. When the fetch fails, an older cached copy is still used: stale
 * elements put satellites slightly off, none put them nowhere.
 */
export async function loadStarlinkTles(): Promise<TleRecord[]> {
  const cached = readCachedTles();
  let tleText = cached && Date.now() - cached.fetchedAtMs < TLE_MAX_AGE_MS ? cached.text : null;

  if (!tleText) {
    try {
      const tleResponse = await fetch(TLE_URL);
      if (!tleResponse.ok) {
        throw new EphemerisError("source", `TLE fetch failed: HTTP ${tleResponse.status}`);
      }
      const fetched = await tleResponse.text();
      if (!fetched.includes("\n1 ")) {
        throw new EphemerisError("source", "TLE fetch returned unexpected content");
      }
      tleText = fetched;
      try {
        localStorage.setItem(
          TLE_CACHE_KEY,
          JSON.stringify({ fetchedAtMs: Date.now(), text: fetched }),
        );
      } catch {
        // storage full — run uncached
      }
    } catch (error) {
      // Orbits drift slowly enough that a stale set still beats an empty sky:
      // yesterday's elements put a satellite a little off, no elements put it
      // nowhere. Only report failure when there is nothing to fall back on.
      if (cached) {
        tleText = cached.text;
      } else if (error instanceof EphemerisError) {
        throw error;
      } else {
        // fetch() itself rejected — DNS, offline, blocked, connection dropped.
        throw new EphemerisError("offline", `TLE fetch could not be made: ${String(error)}`);
      }
    }
  }

  return parseTles(tleText);
}

/** Three-line TLE text (name, line 1, line 2) into records, skipping malformed ones. */
export function parseTles(text: string): TleRecord[] {
  const lines = text.split(/\r?\n/);
  const records: TleRecord[] = [];
  for (let index = 0; index + 2 < lines.length + 1; index += 3) {
    const name = lines[index]?.trim();
    const line1 = lines[index + 1];
    const line2 = lines[index + 2];
    if (name && line1?.startsWith("1 ") && line2?.startsWith("2 ")) {
      records.push({ name, line1, line2 });
    }
  }
  return records;
}
