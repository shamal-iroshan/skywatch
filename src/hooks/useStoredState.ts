// State that survives a restart: read from localStorage once on mount, written
// back (as JSON) on every change. `parse` turns the stored text (or null) into a
// valid value, so a missing or stale entry simply yields the default.

import { useCallback, useState } from "react";

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function useStoredState<T>(
  key: string,
  parse: (raw: string | null) => T,
): [T, (next: T) => void] {
  const [value, setValue] = useState(() => parse(readStorage(key)));
  const update = useCallback(
    (next: T) => {
      setValue(next);
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // Storage full or blocked: the choice still holds for this session.
      }
    },
    [key],
  );
  return [value, update];
}
