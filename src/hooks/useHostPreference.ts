// A preference the desktop app's main process owns (tray and menu-bar options),
// read through the preload bridge: seeded once, then kept in step with main's
// change feed (so a tray toggle updates an open settings screen). Writes are
// optimistic and then corrected to what main reports back.

import { useEffect, useState } from "react";

/** null when the bridge doesn't offer this preference (browser tab, or another
 *  platform), which is what hides its settings row. */
export function useHostPreference<T>(
  read: (() => Promise<T>) | undefined,
  write: ((value: T) => Promise<T>) | undefined,
  subscribe: ((listener: (value: T) => void) => () => void) | undefined,
  initial: T,
): [T, (value: T) => void] | null {
  const [value, setValue] = useState<T>(initial);

  useEffect(() => {
    if (!write) return;
    let active = true;
    void read?.().then((stored) => {
      if (active) setValue(stored);
    });
    const unsubscribe = subscribe?.((next) => setValue(next));
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [read, write, subscribe]);

  if (!write) return null;
  return [
    value,
    (next: T) => {
      setValue(next);
      void write(next).then(setValue);
    },
  ];
}
