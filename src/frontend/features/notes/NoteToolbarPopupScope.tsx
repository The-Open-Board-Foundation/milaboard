import { useCallback, useRef, type ReactNode } from 'react';
import { NoteToolbarPopups, type NoteToolbarPopup } from './noteToolbarPopups';

export function NoteToolbarPopupScope({ children }: { children: ReactNode }) {
  const active = useRef<NoteToolbarPopup | null>(null);
  const dismiss = useCallback(() => {
    const current = active.current;
    if (current?.dismiss() === false) return false;
    if (active.current === current) active.current = null;
    return true;
  }, []);
  const claim = useCallback((popup: NoteToolbarPopup) => {
    if (active.current?.id !== popup.id && !dismiss()) return false;
    active.current = popup;
    return true;
  }, [dismiss]);
  const release = useCallback((id: string) => {
    if (active.current?.id === id) active.current = null;
  }, []);
  const hasOpenPopup = useCallback(() => active.current !== null, []);
  return <NoteToolbarPopups.Provider value={{ claim, release, dismiss, hasOpenPopup }}>{children}</NoteToolbarPopups.Provider>;
}
