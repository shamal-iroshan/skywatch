// Follows the desktop host's update check: seeded once, then kept in step with
// main's change feed. Null where there is no host (a plain browser tab).

import { useEffect, useState } from "react";
import type { UpdateState } from "@core/updateCheck";

export interface UpdateControls {
  state: UpdateState | null;
  skip: (version: string) => void;
  setEnabled: (on: boolean) => void;
}

export function useUpdateState(): UpdateControls | null {
  const host = window.skywatch;
  const bridged = typeof host?.updateState === "function" ? host : null;
  const [state, setState] = useState<UpdateState | null>(null);

  useEffect(() => {
    if (!bridged) return;
    let active = true;
    void bridged.updateState?.().then((value) => {
      if (active) setState(value);
    });
    const unsubscribe = bridged.onUpdateState?.((value) => setState(value));
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [bridged]);

  if (!bridged) return null;
  return {
    state,
    skip: (version) => void bridged.skipUpdate?.(version).then(setState),
    setEnabled: (on) => void bridged.setUpdateChecks?.(on).then(setState),
  };
}

/**
 * When the update popup is open. A newer release opens it once per run; "Later"
 * closes it until the header button reopens it; "Skip this version" silences
 * that release for good.
 */
export function useUpdatePrompt() {
  const updates = useUpdateState();
  const state = updates?.state ?? null;
  const [dismissedVersion, setDismissedVersion] = useState<string | null>(null);
  const [forced, setForced] = useState(false);
  const open =
    state !== null &&
    state.available &&
    (forced || (!state.skipped && dismissedVersion !== state.latest));
  return {
    /** null outside the desktop app. */
    updates,
    state,
    open,
    /** The header's "Update" button. */
    show: () => setForced(true),
    /** "Later" / closing the popup. */
    dismiss: () => {
      setForced(false);
      if (state) setDismissedVersion(state.latest);
    },
  };
}
