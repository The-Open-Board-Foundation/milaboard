import { createContext, useContext } from 'react';

export const SyncedNoteLocationsContext = createContext(null);

export function useSyncedNoteLocations() {
  return useContext(SyncedNoteLocationsContext);
}
