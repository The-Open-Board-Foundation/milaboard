import { createContext, useCallback, useContext, useEffect, useId } from 'react';

export type NoteToolbarPopup = { id: string; dismiss: () => boolean | void };

export const NoteToolbarPopups = createContext<{
  claim: (popup: NoteToolbarPopup) => boolean;
  release: (id: string) => void;
  dismiss: () => boolean;
  hasOpenPopup: () => boolean;
} | null>(null);

export const useDismissNoteToolbarPopup = () => useContext(NoteToolbarPopups)?.dismiss;

export const useHasNoteToolbarPopup = () => useContext(NoteToolbarPopups)?.hasOpenPopup;

export function useNoteToolbarPopup() {
  const scope = useContext(NoteToolbarPopups);
  const id = useId();
  const release = scope?.release;
  const claim = scope?.claim;
  const close = useCallback(() => release?.(id), [id, release]);
  useEffect(() => close, [close]);
  const open = useCallback((dismiss: NoteToolbarPopup['dismiss']) => claim?.({ id, dismiss }) ?? true, [claim, id]);
  return { open, close };
}
