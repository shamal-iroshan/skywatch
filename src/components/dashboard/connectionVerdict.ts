// The header's one-word answer to "is my internet OK right now?", from the same
// live figures the dashboard shows: the dish's PoP ping and how many pings got
// through in the last minute. Weather keeps its own badge beside it.

import type { DishConnectionState } from "../../hooks/useDishTelemetry";

export type ConnectionVerdict = "connecting" | "unreachable" | "good" | "fair" | "poor";

/** Below this share of pings answered, the link is visibly dropping. */
const POOR_PING_SUCCESS = 90;
/** Below this, or above FAIR_LATENCY_MS, browsing still works but calls stutter. */
const FAIR_PING_SUCCESS = 98;
const FAIR_LATENCY_MS = 120;

export function connectionVerdict(
  state: DishConnectionState,
  latencyMs: number | null,
  pingSuccessPercent: number | null,
): ConnectionVerdict {
  if (state !== "online") return state;
  // No reading yet in the first seconds online: don't judge on nothing.
  if (pingSuccessPercent === null || pingSuccessPercent <= 0) return "good";
  if (pingSuccessPercent < POOR_PING_SUCCESS) return "poor";
  if (pingSuccessPercent < FAIR_PING_SUCCESS) return "fair";
  if (latencyMs !== null && latencyMs > FAIR_LATENCY_MS) return "fair";
  return "good";
}
