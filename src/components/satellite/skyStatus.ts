// What the sky view says about itself: the top bar's status chip, the message
// held in the middle of an empty stage, the dock's hint, and the advice behind
// the obstructed figure. Pure, so every combination can be pinned in a test.

/** live: the dish's current map and the live constellation. history: a stored
 *  snapshot from the time-lapse. offline: live, but the dish isn't answering. */
export type SkyStatusKind = "live" | "offline" | "history";

export interface SkyViewFacts {
  viewingHistory: boolean;
  /** The dish isn't answering. */
  stale: boolean;
  /** No WebGL context could be opened. */
  unsupported: boolean;
  /** The dish's obstruction map has arrived. */
  hasSurvey: boolean;
  /** 0–1, from the dish's obstruction stats. */
  fractionObstructed: number;
}

/** Below this the sky counts as clear (0.5%: a few stray cells). */
const CLEAR_SKY_FRACTION = 0.005;

export function skyViewState({
  viewingHistory,
  stale,
  unsupported,
  hasSurvey,
  fractionObstructed,
}: SkyViewFacts) {
  // A scrubbed snapshot is a past sky whatever the dish is doing now.
  const status: SkyStatusKind = viewingHistory ? "history" : stale ? "offline" : "live";
  const stageMessage = unsupported
    ? "satellite.noWebGl"
    : !hasSurvey
      ? "satellite.waitingForMap"
      : null;
  const hintKey = viewingHistory ? "satellite.timeLapse" : "satellite.controlsHint";
  // The advice reads the live obstruction stats, so it can't describe a
  // snapshot; and with no map yet there is nothing for it to explain.
  const obstructionNoteKey =
    viewingHistory || !hasSurvey
      ? null
      : fractionObstructed < CLEAR_SKY_FRACTION
        ? "satellite.clearViewNote"
        : "obstruction.obstructedNote";
  return { status, stageMessage, hintKey, obstructionNoteKey } as const;
}
