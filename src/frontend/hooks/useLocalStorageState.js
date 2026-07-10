import { useState } from 'react';

// State persisted to localStorage. `migrate` (optional) receives the parsed
// saved value and may return a fixed-up version — use it to evolve old
// persisted shapes without a version dance.
export function useLocalStorageState(key, defaults, migrate) {
  const [state, setState] = useState(() => {
    const saved = localStorage.getItem(key);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        return migrate ? migrate(parsed) : parsed;
      } catch {
        // Corrupt entry — fall through to defaults
      }
    }
    return defaults;
  });

  const save = (updated) => {
    setState(updated);
    localStorage.setItem(key, JSON.stringify(updated));
  };

  return [state, save];
}
