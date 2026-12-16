import { useEffect } from 'react';
import { SECTION_UNSORTED, itemSection } from '../../shared/domain/itemSections';
import { getNestedCardIds } from '../features/boards/nestedSelection';
import { hasProtectedNoteContent } from '../lib/noteTrashProtection';
import { getItemDisplayText, getItemSearchText } from '../../shared/domain/itemText';
import {
  isCanvasNavigationTargetExcluded
} from '../features/canvas/navigationGuards';
import {
  computeBoardClipboardFingerprint,
  createBoardClipboardDescriptor,
  parseBoardClipboardEvent,
  writeBoardClipboardEvent
} from '../features/boards/boardClipboardTransport';

const isTextEditingEvent = (event: any) => {
  const activeElement = document.activeElement;
  const eventTarget = event.target instanceof Element ? event.target : null;
  const isTextElement = (element: any) => {
    const tag = element?.tagName;
    const contentEditable = element?.getAttribute('contenteditable');
    return tag === 'TEXTAREA' || tag === 'INPUT'
      || contentEditable === 'true' || contentEditable === 'plaintext-only'
      || element?.isContentEditable;
  };
  const isTableEditingTarget = (element: any) => element instanceof Element
    && Boolean(element.closest('.table-cell, [data-table-unsorted], [role="grid"], [role="gridcell"]'));
  return isTextElement(activeElement) || isTextElement(eventTarget)
    || isTableEditingTarget(activeElement) || isTableEditingTarget(eventTarget);
};

const hasNativeTextSelection = () => {
  const selection = document.getSelection?.();
  return Boolean(selection && !selection.isCollapsed && selection.toString());
};

const isOverlayOwnedEvent = (event: any) => {
  const targets = [event.target, document.activeElement];
  const explicitOverlaySelector = [
    'input', 'textarea', 'select', '[contenteditable="true"]', '[contenteditable="plaintext-only"]',
    '[role="menu"]', '[role^="menuitem"]', '[role="dialog"]', '[role="listbox"]', '[role="combobox"]',
    '[data-attached-comment-thread-cluster]', '[data-attached-comment-placement]',
    '[role="grid"]', '[role="gridcell"]', '.table-cell', '[data-table-unsorted]',
    '[data-note-toolbar]', '[data-toolbar-size]', '.mila-toolbar', '.board-header', '[aria-modal="true"]'
  ].join(', ');
  return targets.some(target => {
    if (!(target instanceof Element)) return false;
    if (target.closest(explicitOverlaySelector)) return true;
    // Board item controls, such as line endpoint handles, are valid shortcut
    // targets. Generic buttons outside the board surface remain excluded.
    if (target.closest('[data-board-surface], #unsorted-dropzone')) return false;
    return isCanvasNavigationTargetExcluded(target);
  });
};

const clipboardPlainText = (packet: any) => packet.entries
  .map((entry: any) => getItemDisplayText(entry?.item) || getItemSearchText(entry?.item))
  .filter(Boolean)
  .join('\n');

const hasNativeClipboardData = (event: any) => {
  const transfer = event.clipboardData;
  if (!transfer) return false;
  if (transfer.types && Array.from(transfer.types).length > 0) return true;
  try {
    return Boolean(transfer.getData('text/plain') || transfer.getData('text/html'));
  } catch {
    return true;
  }
};

const packetMatchesDescriptor = (packet: any, descriptor: any) => packet?.version === 1
  && Array.isArray(packet.entries)
  && packet.copyId === descriptor.copyId
  && packet.intent === descriptor.intent
  && ['actorIdentity', 'ownerUserId', 'namespace', 'boardKey', 'stableBoardId']
    .every(key => packet.source?.[key] === descriptor.source?.[key])
  && packet.entries.length === descriptor.entries.length
  && packet.entries.every((entry: any, index: any) => {
    const descriptorEntry = descriptor.entries[index];
    if (entry.item?.id !== descriptorEntry?.itemId
      || (entry.containerId ?? null) !== descriptorEntry?.containerId) return false;
    if (descriptor.intent !== 'cut') return true;
    return computeBoardClipboardFingerprint(entry.item) === descriptorEntry.itemFingerprint
      && (descriptorEntry.containerId === null
        ? descriptorEntry.containerFingerprint === undefined
        : computeBoardClipboardFingerprint(entry.containerSnapshot) === descriptorEntry.containerFingerprint);
  });

const descriptorsMatchExactly = (trusted: any, incoming: any) => trusted?.version === incoming?.version
  && trusted.version === 1
  && trusted.intent === incoming.intent
  && trusted.copyId === incoming.copyId
  && ['actorIdentity', 'ownerUserId', 'namespace', 'boardKey', 'stableBoardId']
    .every(key => trusted.source?.[key] === incoming.source?.[key])
  && Array.isArray(trusted.entries) && Array.isArray(incoming.entries)
  && trusted.entries.length === incoming.entries.length
  && trusted.entries.every((entry: any, index: any) => {
    const incomingEntry = incoming.entries[index];
    return entry.itemId === incomingEntry?.itemId
      && (entry.containerId ?? null) === (incomingEntry?.containerId ?? null)
      && (trusted.intent !== 'cut' || (entry.itemFingerprint === incomingEntry?.itemFingerprint
        && (entry.containerId === null
          ? entry.containerFingerprint === undefined && incomingEntry?.containerFingerprint === undefined
          : entry.containerFingerprint === incomingEntry?.containerFingerprint)));
  });

// Canonical distances match the observed 8px/40px moves at Small and 10px/50px
// moves at Large.
const CANVAS_NUDGE_DISTANCE = 10;
const CANVAS_NUDGE_SHIFT_DISTANCE = 50;

// Global board shortcuts read through a live state ref so the listener remains
// stable while still operating on the latest selection and item snapshot.
const MIDDLE_CLICK_PASTE_WINDOW_MS = 400;

export function useBoardKeyboardShortcuts({
  stateRef,
  clipboardRef,
  copyCommands,
  tryPasteTrash,
  deleteItems,
  onNotice,
  deleteAttachedThread,
  deleteNestedCard,
  setSelectedItemIds,
  setNestedSelection,
  setEditingItemId,
  closeContextMenu,
  moveSelectionForward,
  moveSelectionBackward,
  nudgeSelection,
  reorderRows,
  dragState,
  undo,
  redo,
  copyOnly = false,
  allowHistory = false,
  historyOnly = false,
  disabled = false
}: any) {
  useEffect(() => {
    const canHandleClipboardEvent = (event: any, operation: any) => !disabled && !event.defaultPrevented
      && !stateRef.current?.attachedThreadSelection
      && !stateRef.current?.drawingMode && !dragState?.current
      && !isTextEditingEvent(event)
      && !isOverlayOwnedEvent(event)
      && !((operation === 'copy' || operation === 'cut') && hasNativeTextSelection())
      && !(operation === 'paste' && copyOnly)
      && !(operation === 'cut' && copyOnly);

    const handleCopy = (event: any) => {
      if (!canHandleClipboardEvent(event, 'copy')) return;
      if (!copyCommands?.copy()) return;
      const packet = clipboardRef.current;
      const descriptor = createBoardClipboardDescriptor(packet);
      if (!descriptor || !writeBoardClipboardEvent(event.clipboardData, descriptor, clipboardPlainText(packet))) return;
      event.preventDefault();
      closeContextMenu();
    };

    const handleCut = (event: any) => {
      if (!canHandleClipboardEvent(event, 'cut')) return;
      if (!copyCommands?.cut()) return;
      const packet = clipboardRef.current;
      const descriptor = createBoardClipboardDescriptor(packet);
      if (!descriptor || !writeBoardClipboardEvent(event.clipboardData, descriptor, clipboardPlainText(packet))) return;
      event.preventDefault();
      closeContextMenu();
    };

    const handlePaste = (event: any) => {
      if (!canHandleClipboardEvent(event, 'paste')) return;
      const descriptor = parseBoardClipboardEvent(event);
      const useAppClipboardFallback = !descriptor && !hasNativeClipboardData(event)
        && copyCommands?.canPasteItems?.();
      const isUnsortedFocus = [event.target, document.activeElement].some(target => (
        target instanceof Element && target.closest('#unsorted-dropzone')
      ));
      const pasteOptions = isUnsortedFocus ? { section: SECTION_UNSORTED } : undefined;
      if (!descriptor && !useAppClipboardFallback) {
        if (!event.clipboardData) return;
        try {
          if (!copyCommands?.pasteExternalClipboard?.(event.clipboardData, pasteOptions)) return;
        } catch (error: any) {
          event.preventDefault();
          copyCommands?.run?.(Promise.reject(error));
          closeContextMenu();
          return;
        }
        event.preventDefault();
        closeContextMenu();
        return;
      }

      event.preventDefault();
      void (async () => {
        if (descriptor) {
          const packet = clipboardRef.current;
          const matchesConsumedCut = descriptorsMatchExactly(packet?.consumedCutDescriptor, descriptor);
          if (matchesConsumedCut && packet?.version === 0) return;
          if (!(matchesConsumedCut && packet?.version === 1 && packet.intent === 'copy')
            && !packetMatchesDescriptor(packet, descriptor)) {
            const imported = await copyCommands.run(copyCommands.importClipboardDescriptor(descriptor));
            if (imported !== true) return;
          }
        }
        copyCommands.run(copyCommands.paste({ ...pasteOptions, keyboard: true }));
        closeContextMenu();
      })();
    };

    const getShortcutTarget = (event: any) => {
      const activeElement = document.activeElement;
      const activeTag = activeElement?.tagName;
      const contentEditable = activeElement?.getAttribute('contenteditable');
      const eventTarget = event.target instanceof Element ? event.target : null;
      const targetTag = eventTarget?.tagName;
      const targetContentEditable = eventTarget?.getAttribute('contenteditable');
      const isEditingText = activeTag === 'TEXTAREA'
        || activeTag === 'INPUT'
        || contentEditable === 'true'
        || contentEditable === 'plaintext-only'
        || targetTag === 'TEXTAREA'
        || targetTag === 'INPUT'
        || targetContentEditable === 'true'
        || targetContentEditable === 'plaintext-only'
        || eventTarget?.isContentEditable;
      return { activeElement, activeTag, eventTarget, targetTag, isEditingText };
    };

    const allowsSelectionShortcut = (event: any, key: string, hasCommandModifier: boolean,
      { activeElement, activeTag, eventTarget, targetTag }: ReturnType<typeof getShortcutTarget>) => {
      const mutatingSelectionShortcut = isDeleteKey(event) || (hasCommandModifier && !event.altKey && (key === 'a' || key === 'd'));
      return !mutatingSelectionShortcut || !(activeTag === 'SELECT' || targetTag === 'SELECT'
        || (activeElement as any)?.isContentEditable || eventTarget?.isContentEditable || isOverlayOwnedEvent(event));
    };

    const isDeleteKey = (event: any) => event.key === 'Delete' || event.key === 'Backspace';
    const isHistoryKey = (key: string) => key === 'z' || key === 'y';

    const allowsShortcutMode = (event: any, key: string, hasCommandModifier: boolean) => {
      if (historyOnly) {
        if (!hasCommandModifier || event.altKey || !(allowHistory && isHistoryKey(key))) return false;
      }

      if (copyOnly) {
        if (!hasCommandModifier || event.altKey || (key !== 'c' && key !== 'a' && !(allowHistory && isHistoryKey(key)))) return false;
      }
      return true;
    };

    const handleAttachedThreadShortcut = (event: any, key: string, hasCommandModifier: boolean) => {
      if (!stateRef.current.attachedThreadSelection) return false;
      if (!isDeleteKey(event)) return !(hasCommandModifier && isHistoryKey(key));
      if (isOverlayOwnedEvent(event)) { event.preventDefault(); return true; }
      event.preventDefault();
      if (!copyOnly) void deleteAttachedThread?.();
      return true;
    };

    const canMoveCanvasSelection = (event: any, activeElement: Element | null, isUnsortedFocus: boolean,
      { items, selectedItemIds, nestedSelection }: any) => {
      const hasCanvasSelection = selectedItemIds.length > 0
        && selectedItemIds.every((id: any) => items.some((item: any) => item.id === id));
      const editingOverlay = isCanvasNavigationTargetExcluded(activeElement)
        || isCanvasNavigationTargetExcluded(event.target);
      return !(event.isComposing || event.keyCode === 229 || copyOnly
        || stateRef.current.drawingMode || dragState?.current || nestedSelection
        || isUnsortedFocus || editingOverlay || !hasCanvasSelection);
    };

    const handleCanvasArrow = (event: any, hasCommandModifier: boolean, activeElement: Element | null,
      isUnsortedFocus: boolean, state: any) => {
      if (hasCommandModifier && event.shiftKey && !event.altKey
          && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
        const canMove = canMoveCanvasSelection(event, activeElement, isUnsortedFocus, state);
        if (event.repeat || !canMove) return true;
        event.preventDefault();
        if (event.key === 'ArrowUp') moveSelectionForward?.();
        else moveSelectionBackward?.();
        return true;
      }

      if (hasCommandModifier || event.altKey || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return false;
      if (!canMoveCanvasSelection(event, activeElement, isUnsortedFocus, state)) return true;
      const distance = event.shiftKey ? CANVAS_NUDGE_SHIFT_DISTANCE : CANVAS_NUDGE_DISTANCE;
      const delta = event.key === 'ArrowUp' ? { dx: 0, dy: -distance }
        : event.key === 'ArrowDown' ? { dx: 0, dy: distance }
          : event.key === 'ArrowLeft' ? { dx: -distance, dy: 0 }
            : { dx: distance, dy: 0 };
      if (nudgeSelection?.(delta.dx, delta.dy)) event.preventDefault();
      return true;
    };

    const handleRowArrow = (event: KeyboardEvent, isUnsortedFocus: boolean, state: any) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing || event.keyCode === 229
          || dragState?.current || state.editingItemId || isOverlayOwnedEvent(event)
          || isCanvasNavigationTargetExcluded(event.target) || isCanvasNavigationTargetExcluded(document.activeElement)
          || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return false;
      if (!state.nestedSelection && (!isUnsortedFocus || !state.selectedItemIds.length
          || !state.selectedItemIds.every((id: string) => state.allItems.some((item: any) =>
            item.id === id && itemSection(item) === SECTION_UNSORTED)))) return false;
      event.preventDefault();
      reorderRows?.(event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 1, event.shiftKey, event.repeat);
      return true;
    };

    const handleSelectionDelete = (event: any, { nestedSelection, selectedItemIds, allItems }: any) => {
      if (copyOnly) return;
      event.preventDefault();
      if (event.isComposing || event.keyCode === 229) return;
      if (nestedSelection) {
        deleteNestedCard(nestedSelection, { protectNotes: true });
      } else {
        const selected = new Set(selectedItemIds);
        if (allItems.some((item: any) => selected.has(item.id)
          && hasProtectedNoteContent(item))) {
          onNotice?.('This selection contains note content. To delete it, open the context menu on a selected item and choose Move to Trash.');
          return;
        }
        deleteItems(selectedItemIds);
      }
      closeContextMenu();
    };

    const handleOpenEditor = (event: any, { editingItemId, nestedSelection, allItems, selectedItemIds }: any) => {
      if (copyOnly || editingItemId || event.isComposing || event.keyCode === 229
          || isCanvasNavigationTargetExcluded(event.target)) return;
      if (getNestedCardIds(nestedSelection).length > 1) return;
      const item = nestedSelection
        ? allItems.find((candidate: any) => candidate.id === nestedSelection.columnId && candidate.type === 'column')
          ?.data?.cards?.find((candidate: any) => candidate.id === nestedSelection.cardId)
        : selectedItemIds.length === 1 ? allItems.find((candidate: any) => candidate.id === selectedItemIds[0]) : null;
      if (['board', 'shortcut', 'file', 'note'].includes(item?.type) || (!nestedSelection && item?.type === 'column')) {
        event.preventDefault();
        setEditingItemId(item.id);
      }
    };

    const pasteStyles = (event: any) => {
      if (copyOnly) return;
      event.preventDefault();
      if (copyCommands.canPasteStyles()) {
        copyCommands.run(copyCommands.pasteStyles());
        closeContextMenu();
      }
    };

    const canUseHistoryShortcut = () => !copyOnly || allowHistory;

    const handleCommandShortcut = (event: any, key: string, isUnsortedFocus: boolean, { allItems, items }: any) => {
      if (key === 'v' && event.altKey) return pasteStyles(event);

      if (key === 'a' && !event.altKey) {
        event.preventDefault();
        const selectionItems = isUnsortedFocus
          ? (allItems || []).filter((item: any) => itemSection(item) === SECTION_UNSORTED && item.type !== 'arrow')
          : items;
        setSelectedItemIds(selectionItems.map((item: any) => item.id));
        setNestedSelection?.(null);
        closeContextMenu();
        return;
      }
      if (isHistoryKey(key)) {
        if (!canUseHistoryShortcut()) return;
        event.preventDefault();
        if (key === 'y' || event.shiftKey) redo();
        else undo();
        closeContextMenu();
        return;
      }

      if (key === 'd') {
        if (copyOnly) return;
        event.preventDefault();
        copyCommands?.run(copyCommands.duplicate());
        closeContextMenu();
        return;
      }
    };

    const isReservedDuplicateShortcut = (event: any) => (
      (event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'd'
    );

    const isOpenEditorShortcut = (event: any, hasCommandModifier: boolean) => (
      !hasCommandModifier && !event.altKey && !event.shiftKey && event.key === 'Enter'
    );

    const handleKeyDown = (event: any) => {
      if (disabled || event.defaultPrevented) return;
      if (isReservedDuplicateShortcut(event)) return;
      const target = getShortcutTarget(event);
      if (target.isEditingText || stateRef.current.drawingMode) return;

      const key = event.key.toLowerCase();
      const hasCommandModifier = event.ctrlKey || event.metaKey;
      if (!allowsSelectionShortcut(event, key, hasCommandModifier, target)) return;
      if (handleAttachedThreadShortcut(event, key, hasCommandModifier)) return;
      if (!allowsShortcutMode(event, key, hasCommandModifier)) return;

      const state = stateRef.current;
      const { activeElement } = target;
      const isUnsortedFocus = [event.target, activeElement].some(target => (
        target instanceof Element && target.closest('#unsorted-dropzone')
      ));

      if (key === 'v' && hasCommandModifier && !event.altKey && !event.shiftKey && !event.isComposing
          && event.keyCode !== 229 && canHandleClipboardEvent(event, 'paste') && tryPasteTrash
          && (event.repeat || tryPasteTrash(isUnsortedFocus ? { section: SECTION_UNSORTED } : undefined))) {
        event.preventDefault();
        event.stopPropagation();
        closeContextMenu();
        return;
      }

      if (handleRowArrow(event, isUnsortedFocus, state) || handleCanvasArrow(event, hasCommandModifier, activeElement, isUnsortedFocus, state)) return;
      if (isDeleteKey(event)) return handleSelectionDelete(event, state);
      if (isOpenEditorShortcut(event, hasCommandModifier)) handleOpenEditor(event, state);
      if (hasCommandModifier) handleCommandShortcut(event, key, isUnsortedFocus, state);
    };

    // On Linux a middle click pastes the primary selection. That click pans the
    // board, so drop paste events that follow a middle button event closely.
    let lastMiddleButtonAt = -Infinity;
    const noteMiddleButton = (event: MouseEvent) => {
      if (event.button === 1) lastMiddleButtonAt = performance.now();
    };
    const blockMiddleClickPaste = (event: Event) => {
      if (performance.now() - lastMiddleButtonAt > MIDDLE_CLICK_PASTE_WINDOW_MS) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    window.addEventListener('mousedown', noteMiddleButton, true);
    window.addEventListener('mouseup', noteMiddleButton, true);
    window.addEventListener('auxclick', noteMiddleButton, true);
    window.addEventListener('paste', blockMiddleClickPaste, true);
    document.addEventListener('copy', handleCopy);
    document.addEventListener('cut', handleCut);
    document.addEventListener('paste', handlePaste);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', noteMiddleButton, true);
      window.removeEventListener('mouseup', noteMiddleButton, true);
      window.removeEventListener('auxclick', noteMiddleButton, true);
      window.removeEventListener('paste', blockMiddleClickPaste, true);
      document.removeEventListener('copy', handleCopy);
      document.removeEventListener('cut', handleCut);
      document.removeEventListener('paste', handlePaste);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [clipboardRef, closeContextMenu, copyCommands, deleteAttachedThread, deleteItems, deleteNestedCard, dragState, moveSelectionBackward, moveSelectionForward, nudgeSelection, onNotice, redo, reorderRows, setEditingItemId, setSelectedItemIds, setNestedSelection, stateRef, tryPasteTrash, undo, copyOnly, allowHistory, historyOnly, disabled]);
}
