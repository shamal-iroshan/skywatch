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
