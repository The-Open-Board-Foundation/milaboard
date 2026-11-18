import { createContext, useContext } from 'react';

export const SyncedNoteLocationsContext = createContext<any>(null);

export function useSyncedNoteLocations() {
  return useContext(SyncedNoteLocationsContext);
}
