import { useCallback, useEffect, useState } from 'react';

const STORAGE_KEY = 'milaboard.unsortedPanelChoices.v1';
const MAX_CHOICES = 100;
type Choice = [key: string, open: boolean];

function readChoices(): Map<string, boolean> {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (Array.isArray(stored)) {
      return new Map(stored.slice(-MAX_CHOICES).filter((entry): entry is Choice =>
        Array.isArray(entry) && typeof entry[0] === 'string' && typeof entry[1] === 'boolean'));
    }
  } catch {
    // Keep choices in memory when storage is unavailable.
  }
  return new Map();
}

function withChoice(choices: Map<string, boolean>, key: string, open: boolean) {
  const next = new Map(choices);
  next.delete(key);
  next.set(key, open);
  if (next.size > MAX_CHOICES) next.delete(next.keys().next().value!);
  return next;
}

function persistChoice(key: string, open: boolean) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify([...withChoice(readChoices(), key, open)]));
  } catch {
    // The local choice still applies when storage is unavailable.
  }
}

/** Reveal cards on entry when a board has content only in Unsorted. */
export function useUnsortedPanelVisibility(
  boardKey: string | null, canvasCount: number, unsortedCount: number, dragging: boolean, viewportStorageKey?: string
) {
  const storageKey = boardKey ? viewportStorageKey : undefined;
  const scope = storageKey || (boardKey ? `board:${boardKey}` : null);
  const [choices, setChoices] = useState(readChoices);
  const [autoClose, setAutoClose] = useState<{ key: string } | null>(null);
  const [previous, setPrevious] = useState<{
    scope: string | null;
    open: boolean;
    hadItems: boolean;
    dragging: boolean;
  } | null>(null);
  const current = previous?.scope === scope ? previous : null;
  const hasItems = unsortedCount > 0;
  const emptiedDuringDrag = current?.dragging && !dragging && current.hadItems && !hasItems;
  const preferred = scope !== null && (choices.get(scope) ?? (canvasCount === 0 && hasItems));
  // A pickup promotes the card to the canvas before the pointer is released.
  // Keep the drop target and canvas bounds stable until the gesture settles.
  const open = dragging && current ? current.open : !emptiedDuringDrag && preferred;

  const hadItems = dragging ? current?.hadItems ?? hasItems : hasItems;
  if (!current || current.open !== open || current.hadItems !== hadItems || current.dragging !== dragging) {
    setPrevious({ scope, open, hadItems, dragging });
    if (emptiedDuringDrag && scope) {
      setChoices(withChoice(choices, scope, false));
      if (storageKey) setAutoClose({ key: storageKey });
    }
  }

  useEffect(() => {
    if (autoClose) persistChoice(autoClose.key, false);
  }, [autoClose]);

  const setOpen = useCallback((value: boolean) => {
    if (!scope) return;
    setPrevious(current => current?.scope === scope && current.dragging ? { ...current, open: value } : current);
    setChoices(currentChoices => withChoice(currentChoices, scope, value));
    if (storageKey) persistChoice(storageKey, value);
  }, [scope, storageKey]);
  return [open, setOpen] as const;
}
