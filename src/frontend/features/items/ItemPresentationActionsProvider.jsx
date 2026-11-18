import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ItemPresentationRegistryContext, ItemPresentationRevisionContext } from './ItemPresentationActionsContext.js';
import { useNoteEditing } from '../notes/useNoteEditing.js';

export function ItemPresentationActionsProvider({ children }) {
  const { activeEditor, activeEditorActions, finishActiveEditor } = useNoteEditing();
  const entriesRef = useRef(new Map());
  const activeKeyRef = useRef(null);
  const finishActiveEditorRef = useRef(finishActiveEditor);
  const activeEditorRef = useRef(activeEditor);
  const activeEditorKeyRef = useRef(activeEditorActions?.itemPresentationKey || null);
  const backdropPointerPendingRef = useRef(false);
  const [revision, setRevision] = useState(0);

  useLayoutEffect(() => { finishActiveEditorRef.current = finishActiveEditor; }, [finishActiveEditor]);
  useLayoutEffect(() => {
    activeEditorRef.current = activeEditor;
    activeEditorKeyRef.current = activeEditorActions?.itemPresentationKey || null;
  }, [activeEditor, activeEditorActions?.itemPresentationKey]);

  useEffect(() => {
    const clearOutsideItem = event => {
      const key = activeKeyRef.current;
      if (!key) return;
      const entry = entriesRef.current.get(key);
      const target = event.target instanceof Element ? event.target : null;
      if (event.type === 'pointerdown') {
        backdropPointerPendingRef.current = false;
        const focusLayer = target?.closest('[data-presentation-focus-layer]');
        const editorElement = activeEditorRef.current?.view?.dom;
        const focusedElement = document.activeElement;
        const editorHasFocus = editorElement instanceof HTMLElement && focusedElement instanceof Node
          && (focusedElement === editorElement || editorElement.contains(focusedElement));
        if (target === focusLayer && editorHasFocus && activeEditorKeyRef.current === key) {
          // Let the focused-card layer finish the editor after it captures
          // the active editor for this backdrop click.
          backdropPointerPendingRef.current = true;
          return;
        }
      } else if (backdropPointerPendingRef.current) {
        return;
      }
      if (target?.closest('[data-note-toolbar]')) return;
      const ownerId = target?.closest('[data-item-presentation-owner-id]')?.getAttribute('data-item-presentation-owner-id');
      if (entry && ownerId === entry.itemId) return;
      finishActiveEditorRef.current?.();
      activeKeyRef.current = null;
      setRevision(value => value + 1);
    };
    const clearBackdropPointer = () => { backdropPointerPendingRef.current = false; };
    document.addEventListener('pointerdown', clearOutsideItem, true);
    document.addEventListener('focusin', clearOutsideItem, true);
    document.addEventListener('pointerup', clearBackdropPointer, true);
    document.addEventListener('pointercancel', clearBackdropPointer, true);
    return () => {
      document.removeEventListener('pointerdown', clearOutsideItem, true);
      document.removeEventListener('focusin', clearOutsideItem, true);
      document.removeEventListener('pointerup', clearBackdropPointer, true);
      document.removeEventListener('pointercancel', clearBackdropPointer, true);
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
