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

const isPlainSpaceKey = (event: any) => event.code === 'Space'
  && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;

const isUsableKeyEvent = (event: any, disabled: boolean) => !disabled && !event.defaultPrevented
  && !event.isComposing && event.keyCode !== 229 && !event.repeat;

const isBoardReadyForShortcut = (current: any, dragState: any) => Boolean(current?.boardLoaded)
  && current.loadedBoardKey === current.boardKey
  && !current.attachedThreadSelection
  && !current.drawingMode && !current.editingItemId && !hasActiveDrag(dragState);

const targetsEditor = (event: any, isExcludedTarget: (target: any) => boolean) => {
  const activeElement = document.activeElement;
  return isEditingText(activeElement) || isEditingText(event.target)
    || isExcludedTarget(activeElement) || isExcludedTarget(event.target);
};

const getSingleSelectedItem = (current: any) => {
  if (current.nestedSelection) {
    const { columnId, cardId } = current.nestedSelection;
    const column = current.allItems?.find((item: any) => item?.id === columnId && item.type === 'column');
    return column?.data?.cards?.find((item: any) => item?.id === cardId) || null;
  }
  if (Array.isArray(current.selectedItemIds) && current.selectedItemIds.length === 1) {
    return current.allItems?.find((item: any) => item?.id === current.selectedItemIds[0]) || null;
  }
  return null;
};

const isUnsortedShortcut = (event: any, command: boolean) => !command && event.altKey && !event.shiftKey
  && (event.key === '`' || event.code === 'Backquote');

const getUnsortedMovableIds = (current: any) => {
  if (current.isReadOnly || current.presentationActive || current.nestedSelection) return null;
  const selectedIds = Array.isArray(current.selectedItemIds) ? current.selectedItemIds : [];
  if (selectedIds.length === 0) return null;
  const selected = current.items?.filter((item: any) => selectedIds.includes(item.id)) || [];
  const movable = selected.filter((item: any) => item.type !== 'arrow'
    && !item.data?.locked && itemSection(item) === SECTION_CANVAS);
  if (selected.length !== selectedIds.length || movable.length !== selectedIds.length) return null;
  return movable.map((item: any) => item.id);
};

const isDetachedSharedRoot = (current: any) => current.namespace === 'shared' && current.breadcrumbDetached === true
  && (current.breadcrumbs?.length || 0) <= 1;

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
  toggleUnsorted,
  startDrawing,
  disabled = false
}: any) {
  useEffect(() => {
    const handleSpaceNavigation = (event: any) => {
      if (!isUsableKeyEvent(event, disabled) || !isPlainSpaceKey(event)) return;

      const current = stateRef.current;
      if (!isBoardReadyForShortcut(current, dragState) || current.presentationActive) return;
      if (targetsEditor(event, isCanvasNavigationTargetExcluded)) return;

      const selected = getSingleSelectedItem(current);
      if (!selected) return;
      if (selected.type === 'board') {
        event.preventDefault();
        void openBoard?.(selected.id);
      } else if (selected.type === 'document') {
        event.preventDefault();
        void openFile?.(selected, null);
      }
    };

    const canUseUtilityShortcut = (event: any, current: any) => isUsableKeyEvent(event, disabled)
      && isBoardReadyForShortcut(current, dragState);

    const handleParentShortcut = (event: any, current: any) => {
      const parent = current.breadcrumbs?.at(-2);
      if (parent?.id) {
        event.preventDefault();
        openBoard?.(parent.id);
        return;
      }
      if (isDetachedSharedRoot(current)) {
        event.preventDefault();
        openHome?.();
      }
    };

    const handleCommandShortcut = (event: any, current: any, command: boolean, key: string) => {
      if (!command || event.altKey || event.shiftKey) return;
      if (event.key === '[') {
        event.preventDefault();
        window.history.back();
        return;
      }

      if (event.key === ']') {
        event.preventDefault();
        window.history.forward();
        return;
      }

      if (key === 'u') {
        handleParentShortcut(event, current);
        return;
      }

      if (event.key === '0') {
        event.preventDefault();
        resetZoomTo100?.();
      }
    };

    const handleUnsortedShortcut = (event: any, current: any, command: boolean) => {
      if (!isUnsortedShortcut(event, command)) return;
      const movableIds = getUnsortedMovableIds(current);
      if (!movableIds) return;
      event.preventDefault();
      moveItemsToUnsorted?.(movableIds);
    };

    const handleKeyDown = (event: any) => {
      const current = stateRef.current;
      if (!canUseUtilityShortcut(event, current)) return;
      const command = isCommand(event);
      const key = event.key.toLowerCase();
      const isPresentationShortcut = command && event.altKey && !event.shiftKey && key === 'p';

      if (targetsEditor(event, isCanvasNavigationEditorOrOverlayTarget)) return;

      if (isPresentationShortcut) {
        event.preventDefault();
        if (current.presentationActive) stopPresentation?.();
        else startPresentation?.(event);
        return;
      }

      if (current.presentationActive) return;
      if (toggleUnsorted && command && !event.altKey && !event.shiftKey && event.key === '\\') {
        event.preventDefault();
        toggleUnsorted();
        return;
      }
      if (startDrawing && current.canWriteBoardItems && !current.boardTrashed
          && !command && !event.altKey && event.shiftKey && key === 'd') {
        event.preventDefault();
        startDrawing();
        return;
      }
      handleCommandShortcut(event, current, command, key);
      handleUnsortedShortcut(event, current, command);
    };

    window.addEventListener('keydown', handleSpaceNavigation, true);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleSpaceNavigation, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [disabled, dragState, moveItemsToUnsorted, openBoard, openFile, openHome, resetZoomTo100, startDrawing, startPresentation, stateRef, stopPresentation, toggleUnsorted]);
}
