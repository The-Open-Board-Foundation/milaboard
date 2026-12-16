import { createContext, useCallback, useContext, useSyncExternalStore } from 'react';

type WorkspaceState = Record<string, unknown>;

export type WorkspaceActions = Record<string, (...args: any[]) => unknown>;

export interface WorkspaceStore {
  getSnapshot: () => WorkspaceState;
  subscribe: (listener: () => void) => () => void;
  setState: (state: WorkspaceState | ((current: WorkspaceState) => WorkspaceState)) => void;
}

export const ActionsContext = createContext<WorkspaceActions>({});

export const StoreContext = createContext<WorkspaceStore | null>(null);

export function createWorkspaceStore(initialState: WorkspaceState = {}) : WorkspaceStore {
  let state = initialState;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => state,
    subscribe: listener => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setState: next => {
      const updated = typeof next === 'function' ? next(state) : next;
      if (Object.is(updated, state)) return;
      state = updated;
      listeners.forEach(listener => listener());
    }
  };
}

export function useWorkspaceActions() {
  return useContext(ActionsContext);
}

export function useWorkspaceStoreApi() {
  const store = useContext(StoreContext);
  if (!store) throw new Error('Workspace store is not available');
  return store;
}

export function useWorkspaceSelector<T>(selector: (state: WorkspaceState) => T): T {
  const store = useWorkspaceStoreApi();
  const getSelectedSnapshot = useCallback(() => selector(store.getSnapshot()), [selector, store]);
  return useSyncExternalStore(store.subscribe, getSelectedSnapshot, getSelectedSnapshot);
}
