import { createContext, useContext } from 'react';
import type { ItemData } from '../../frontend/tools/cardConfiguration';

export interface SyncedNoteLocationsActive {
  noteId: string;
  groupId: string;
  revision: number;
  [field: string]: unknown;
}

export interface SyncedNoteLocations {
  active: SyncedNoteLocationsActive | null;
  toggle: (item: { id: string; data: ItemData }, anchor: HTMLElement | null) => unknown;
}

export const SyncedNoteLocationsContext = createContext<SyncedNoteLocations | null>(null);

export function useSyncedNoteLocations(): SyncedNoteLocations | null {
  return useContext(SyncedNoteLocationsContext);
}
