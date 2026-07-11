import { useState } from 'react';
import { readLocalStorageState } from '../lib/localStorage.js';

// State persisted to localStorage. `migrate` (optional) receives the parsed
// saved value and may return a fixed-up version — use it to evolve old
// persisted shapes without a version dance.
export function useLocalStorageState(key, defaults, migrate, legacyKey) {
  const load = () => readLocalStorageState(localStorage, key, defaults, migrate, legacyKey);
  const [activeKey, setActiveKey] = useState(key);
  const [state, setState] = useState(load);

  // Authentication resolves after the first render. Reset immediately when
  // its account-scoped key changes so one account's in-memory value is never
  // rendered or written under another account.
  if (activeKey !== key) {
    setActiveKey(key);
    setState(load());
  }

  const save = (updated) => {
    setState(updated);
    localStorage.setItem(key, JSON.stringify(updated));
  };

  return [state, save];
}
