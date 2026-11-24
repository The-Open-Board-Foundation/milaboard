import { useEffect } from 'react';
import { SECTION_UNSORTED, itemSection } from '../../shared/domain/itemSections';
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
  deleteItems,
  deleteAttachedThread,
  deleteNestedCard,
  setSelectedItemIds,
  setNestedSelection,
  setEditingItemId,
  closeContextMenu,
  moveSelectionForward,
  moveSelectionBackward,
  nudgeSelection,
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
        copyCommands.run(copyCommands.paste(pasteOptions));
        closeContextMenu();
      })();
    };

    const handleKeyDown = (event: any) => {
      if (disabled || event.defaultPrevented) return;
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'd') return;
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
      if (isEditingText || stateRef.current.drawingMode) return;

      const key = event.key.toLowerCase();
      const hasCommandModifier = event.ctrlKey || event.metaKey;
      const mutatingSelectionShortcut = event.key === 'Delete' || event.key === 'Backspace'
        || (hasCommandModifier && !event.altKey && (key === 'a' || key === 'd'));
      if (mutatingSelectionShortcut && (activeTag === 'SELECT' || targetTag === 'SELECT'
          || (activeElement as any)?.isContentEditable || eventTarget?.isContentEditable || isOverlayOwnedEvent(event))) return;

      if (stateRef.current.attachedThreadSelection) {
        if (event.key === 'Delete' || event.key === 'Backspace') {
          if (isOverlayOwnedEvent(event)) { event.preventDefault(); return; }
          event.preventDefault();
          if (!copyOnly) void deleteAttachedThread?.();
          return;
        }
        if (!(hasCommandModifier && ['z', 'y'].includes(key))) return;
      }

      if (historyOnly) {
        if (!hasCommandModifier || event.altKey || !(allowHistory && (key === 'z' || key === 'y'))) return;
      }

      if (copyOnly) {
        if (!hasCommandModifier || event.altKey || (key !== 'c' && key !== 'a' && !(allowHistory && (key === 'z' || key === 'y')))) return;
      }

      const {
        items,
        allItems,
        selectedItemIds,
        nestedSelection,
        editingItemId
      } = stateRef.current;
      const isUnsortedFocus = [event.target, activeElement].some(target => (
        target instanceof Element && target.closest('#unsorted-dropzone')
      ));

      if ((event.ctrlKey || event.metaKey) && event.shiftKey && !event.altKey
          && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
        const hasCanvasSelection = selectedItemIds.length > 0
          && selectedItemIds.every((id: any) => items.some((item: any) => item.id === id));
        const editingOverlay = isCanvasNavigationTargetExcluded(activeElement)
          || isCanvasNavigationTargetExcluded(event.target);
        if (event.repeat || event.isComposing || event.keyCode === 229 || copyOnly
            || stateRef.current.drawingMode || dragState?.current || nestedSelection
            || isUnsortedFocus || editingOverlay || !hasCanvasSelection) return;

        event.preventDefault();
        if (event.key === 'ArrowUp') moveSelectionForward?.();
        else moveSelectionBackward?.();
        return;
      }

      if (!event.ctrlKey && !event.metaKey && !event.altKey
          && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) {
        const hasCanvasSelection = selectedItemIds.length > 0
          && selectedItemIds.every((id: any) => items.some((item: any) => item.id === id));
        const editingOverlay = isCanvasNavigationTargetExcluded(activeElement)
          || isCanvasNavigationTargetExcluded(event.target);
        if (event.isComposing || event.keyCode === 229 || copyOnly
            || stateRef.current.drawingMode || dragState?.current || nestedSelection
            || isUnsortedFocus || editingOverlay || !hasCanvasSelection) return;
        const distance = event.shiftKey ? CANVAS_NUDGE_SHIFT_DISTANCE : CANVAS_NUDGE_DISTANCE;
        const delta = event.key === 'ArrowUp' ? { dx: 0, dy: -distance }
          : event.key === 'ArrowDown' ? { dx: 0, dy: distance }
            : event.key === 'ArrowLeft' ? { dx: -distance, dy: 0 }
              : { dx: distance, dy: 0 };
        if (nudgeSelection?.(delta.dx, delta.dy)) event.preventDefault();
        return;
      }

      if (event.key === 'Delete' || event.key === 'Backspace') {
        if (copyOnly) return;
        event.preventDefault();
        if (nestedSelection) {
          deleteNestedCard(nestedSelection);
          closeContextMenu();
          return;
        }
        deleteItems(selectedItemIds);
        closeContextMenu();
        return;
      }

      if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        if (copyOnly) return;
        if (!editingItemId && nestedSelection) {
          const column = allItems.find((candidate: any) => candidate.id === nestedSelection.columnId && candidate.type === 'column');
          const item = column?.data?.cards?.find((candidate: any) => candidate.id === nestedSelection.cardId);
          if (item?.type === 'board' || item?.type === 'shortcut' || item?.type === 'file') {
            event.preventDefault();
            setEditingItemId(item.id);
          }
        } else if (!editingItemId && selectedItemIds.length === 1) {
          const item = allItems.find((candidate: any) => candidate.id === selectedItemIds[0]);
          if (item?.type === 'board' || item?.type === 'shortcut' || item?.type === 'column' || item?.type === 'file') {
            event.preventDefault();
            setEditingItemId(item.id);
          }
        }
      }

      if (!event.ctrlKey && !event.metaKey) return;

      if (key === 'v' && event.altKey) {
        if (copyOnly) return;
        event.preventDefault();
        if (copyCommands.canPasteStyles()) {
          copyCommands.run(copyCommands.pasteStyles());
          closeContextMenu();
        }
        return;
      }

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

      if (key === 'z') {
        if (copyOnly && !allowHistory) return;
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
        closeContextMenu();
        return;
      }

      if (key === 'y') {
        if (copyOnly && !allowHistory) return;
        event.preventDefault();
        redo();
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
  }, [clipboardRef, closeContextMenu, copyCommands, deleteAttachedThread, deleteItems, deleteNestedCard, dragState, moveSelectionBackward, moveSelectionForward, nudgeSelection, redo, setEditingItemId, setSelectedItemIds, setNestedSelection, stateRef, undo, copyOnly, allowHistory, historyOnly, disabled]);
}
