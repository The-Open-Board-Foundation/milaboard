import { useEffect } from 'react';
import { SECTION_CANVAS, itemSection } from '../../shared/domain/itemSections';
import { isCanvasNavigationEditorOrOverlayTarget, isCanvasNavigationTargetExcluded } from '../features/canvas/navigationGuards';

const isCommand = (event: any) => event.ctrlKey || event.metaKey;

const isEditingText = (target: any) => {
  if (!(target instanceof Element)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
    || (target instanceof HTMLElement && target.isContentEditable)
    || target.getAttribute('contenteditable') === 'true'
    || target.getAttribute('contenteditable') === 'plaintext-only';
};

const hasActiveDrag = (dragState: any) => Boolean(dragState?.current);

export function useBoardUtilityShortcuts({
  stateRef,
  dragState,
  resetZoomTo100,
  startPresentation,
  stopPresentation,
  openBoard,
  openHome,
  openFile,
  moveItemsToUnsorted,
  disabled = false
}: any) {
  useEffect(() => {
    const handleSpaceNavigation = (event: any) => {
      if (disabled || event.defaultPrevented || event.repeat || event.isComposing || event.keyCode === 229
          || event.code !== 'Space' || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;

      const current = stateRef.current;
      if (!current?.boardLoaded || current.loadedBoardKey !== current.boardKey
          || current.attachedThreadSelection
          || current.drawingMode || current.editingItemId || current.presentationActive || hasActiveDrag(dragState)) return;

      const activeElement = document.activeElement;
      if (isEditingText(activeElement) || isEditingText(event.target)
          || isCanvasNavigationTargetExcluded(activeElement)
          || isCanvasNavigationTargetExcluded(event.target)) return;

      let selected = null;
      if (current.nestedSelection) {
        const { columnId, cardId } = current.nestedSelection;
        const column = current.allItems?.find((item: any) => item?.id === columnId && item.type === 'column');
        selected = column?.data?.cards?.find((item: any) => item?.id === cardId) || null;
      } else if (Array.isArray(current.selectedItemIds) && current.selectedItemIds.length === 1) {
        selected = current.allItems?.find((item: any) => item?.id === current.selectedItemIds[0]) || null;
      }

      if (!selected) return;
      if (selected.type === 'board') {
        event.preventDefault();
        void openBoard?.(selected.id);
      } else if (selected.type === 'document') {
        event.preventDefault();
        void openFile?.(selected, null);
      }
    };

    const handleKeyDown = (event: any) => {
      if (disabled || event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.repeat) return;

      const current = stateRef.current;
      if (!current?.boardLoaded || current.loadedBoardKey !== current.boardKey
          || current.attachedThreadSelection
          || current.drawingMode || current.editingItemId || hasActiveDrag(dragState)) return;

      const activeElement = document.activeElement;
      const command = isCommand(event);
      const key = event.key.toLowerCase();
      const isPresentationShortcut = command && event.altKey && !event.shiftKey && key === 'p';

      if (isEditingText(activeElement) || isEditingText(event.target)
          || isCanvasNavigationEditorOrOverlayTarget(activeElement)
          || isCanvasNavigationEditorOrOverlayTarget(event.target)) return;

      if (isPresentationShortcut) {
        event.preventDefault();
        if (current.presentationActive) stopPresentation?.();
        else startPresentation?.(event);
        return;
      }

      if (current.presentationActive) return;

      if (command && !event.altKey && !event.shiftKey && event.key === '[') {
        event.preventDefault();
        window.history.back();
        return;
      }

      if (command && !event.altKey && !event.shiftKey && event.key === ']') {
        event.preventDefault();
        window.history.forward();
        return;
      }

      if (command && !event.altKey && !event.shiftKey && key === 'u') {
        const parent = current.breadcrumbs?.at(-2);
        if (parent?.id) {
          event.preventDefault();
          openBoard?.(parent.id);
          return;
        }
        if (current.namespace === 'shared' && current.breadcrumbDetached === true
            && (current.breadcrumbs?.length || 0) <= 1) {
          event.preventDefault();
          openHome?.();
        }
        return;
      }

      if (command && !event.altKey && !event.shiftKey && event.key === '0') {
        event.preventDefault();
        resetZoomTo100?.();
        return;
      }

      if (!command && event.altKey && !event.shiftKey
          && (event.key === '`' || event.code === 'Backquote')) {
        if (current.isReadOnly || current.presentationActive || current.nestedSelection) return;
        const selectedIds = Array.isArray(current.selectedItemIds) ? current.selectedItemIds : [];
        if (selectedIds.length === 0) return;
        const selected = current.items?.filter((item: any) => selectedIds.includes(item.id)) || [];
        const movable = selected.filter((item: any) => item.type !== 'arrow'
          && !item.data?.locked && itemSection(item) === SECTION_CANVAS);
        if (selected.length !== selectedIds.length || movable.length !== selectedIds.length) return;
        event.preventDefault();
        moveItemsToUnsorted?.(movable.map((item: any) => item.id));
      }
    };

    window.addEventListener('keydown', handleSpaceNavigation, true);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleSpaceNavigation, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [disabled, dragState, moveItemsToUnsorted, openBoard, openFile, openHome, resetZoomTo100, startPresentation, stateRef, stopPresentation]);
}
