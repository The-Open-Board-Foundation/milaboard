import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ItemPresentationRegistryContext, ItemPresentationRevisionContext } from './ItemPresentationActionsContext.js';
import { useNoteEditing } from '../notes/useNoteEditing.js';

export function ItemPresentationActionsProvider({ children }) {
  const { finishActiveEditor } = useNoteEditing();
  const entriesRef = useRef(new Map());
  const activeKeyRef = useRef(null);
  const finishActiveEditorRef = useRef(finishActiveEditor);
  const [revision, setRevision] = useState(0);

  useLayoutEffect(() => { finishActiveEditorRef.current = finishActiveEditor; }, [finishActiveEditor]);

  useEffect(() => {
    const clearOutsideItem = event => {
      const key = activeKeyRef.current;
      if (!key) return;
      const entry = entriesRef.current.get(key);
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('[data-note-toolbar]')) return;
      const ownerId = target?.closest('[data-item-presentation-owner-id]')?.getAttribute('data-item-presentation-owner-id');
      if (entry && ownerId === entry.itemId) return;
      finishActiveEditorRef.current?.();
      activeKeyRef.current = null;
      setRevision(value => value + 1);
    };
    document.addEventListener('pointerdown', clearOutsideItem, true);
    document.addEventListener('focusin', clearOutsideItem, true);
    return () => {
      document.removeEventListener('pointerdown', clearOutsideItem, true);
      document.removeEventListener('focusin', clearOutsideItem, true);
    };
  }, []);

  const registerItemPresentation = useCallback((key, entry) => {
    if (!key || !entry) return;
    entriesRef.current.set(key, entry);
    setRevision(value => value + 1);
  }, []);
  const unregisterItemPresentation = useCallback((key, entry) => {
    if (!key || entriesRef.current.get(key) !== entry) return;
    entriesRef.current.delete(key);
    if (activeKeyRef.current === key) activeKeyRef.current = null;
    setRevision(value => value + 1);
  }, []);
  const setActiveItemPresentation = useCallback(key => {
    if (activeKeyRef.current === key) return;
    activeKeyRef.current = key || null;
    setRevision(value => value + 1);
  }, []);
  const getItemPresentation = useCallback(key => entriesRef.current.get(key) || null, []);
  const getActiveItemPresentationKey = useCallback(() => activeKeyRef.current, []);
  const finishActiveEditorFromRegistry = useCallback(() => finishActiveEditorRef.current?.(), []);
  const registry = useMemo(() => ({
    registerItemPresentation,
    unregisterItemPresentation,
    setActiveItemPresentation,
    finishActiveEditor: finishActiveEditorFromRegistry,
    getItemPresentation,
    getActiveItemPresentationKey
  }), [registerItemPresentation, unregisterItemPresentation, setActiveItemPresentation, finishActiveEditorFromRegistry, getItemPresentation, getActiveItemPresentationKey]);

  return (
    <ItemPresentationRegistryContext.Provider value={registry}>
      <ItemPresentationRevisionContext.Provider value={revision}>{children}</ItemPresentationRevisionContext.Provider>
    </ItemPresentationRegistryContext.Provider>
  );
}
