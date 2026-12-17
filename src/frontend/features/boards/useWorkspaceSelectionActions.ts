import { useCallback, useMemo, useState } from 'react';
import { canBeColumnCard } from '../../../shared/domain/itemTypes';
import { SECTION_CANVAS, SECTION_UNSORTED, itemSection } from '../../../shared/domain/itemSections';
import { MAX_BOARD_ITEMS } from '../../../shared/domain/limits';
import { planLineConnections } from '../../../shared/domain/lineConnections';
import { applyLegacyLineCurves, captureLegacyLineCurves } from '../../../cards/arrow/legacyLineCurves';
import type { MoveItemEntry } from './useMoveToBoard';

import { getNestedCardIds } from './nestedSelection';
import { resolveNestedCommandSelection, sameNestedCommandSelection } from './nestedSelectionCommands';
import { canCopyNotesToDocument, createDocumentFromNotes } from './copyNotesToDocument';
import { canAlignCanvasItem, getSelection, indexSelectionItems, type SelectionAlignment } from './selectionGeometry';

export type { SelectionAlignment } from './selectionGeometry';

const isMovable = (item: any) => item && item.type !== 'arrow' && !item.data?.locked;

interface MovePicker {
  x: number;
  y: number;
  boardIdentity: string;
  actorIdentity: string;
  items: MoveItemEntry[];
}

export function useWorkspaceSelectionActions({
  allItems, selectedItemIds, nestedSelection, contextMenu, canWrite,
  boardIdentity, stateRef, coordinator, finishActiveEditor, getItemDimensions, setAllItems,
  columnLineCache, interfaceScale, moveToBoard, closeContextMenu, onNotice, onDocumentCopied
}: any) {
  const [movePicker, setMovePicker] = useState<MovePicker | null>(null);
  const closeMovePicker = useCallback(() => setMovePicker(null), []);
  const itemById = useMemo(() => indexSelectionItems(allItems), [allItems]);
  const selected = useMemo(() => getSelection(itemById, selectedItemIds), [itemById, selectedItemIds]);
  const container = contextMenu.columnId ? itemById.get(contextMenu.columnId) : undefined;
  const contextContainer = container?.type === 'column' ? container : undefined;
  const contextItem = contextMenu.columnId ? contextContainer?.data?.cards?.find((card: any) => card.id === contextMenu.itemId)
    : itemById.get(contextMenu.itemId);
  const nestedNotes = getNestedCardIds(nestedSelection).length > 1
    ? resolveNestedCommandSelection(allItems, nestedSelection) : null;
  const selectedNotes = nestedSelection ? nestedNotes?.cards.every(item => item.type === 'note') === true
    : selected.length > 1 && selected.every(item => item.type === 'note');
  const canAlign = canWrite && !nestedSelection && selected.length > 1 && selected.every(canAlignCanvasItem);
  const nestedGroup = contextMenu.nestedGroup;
  const resolvedGroup = nestedGroup && sameNestedCommandSelection(nestedGroup, nestedSelection)
    ? resolveNestedCommandSelection(allItems, nestedGroup) : null;
  const contextSelection = nestedGroup ? resolvedGroup?.cards ?? []
    : contextMenu.columnId ? (contextItem ? [contextItem] : []) : selected;
  const canCopyToDocument = canWrite && (nestedGroup
    ? canCopyNotesToDocument(contextSelection, true)
    : !nestedSelection && canCopyNotesToDocument(selected));
  const canConnect = useMemo(() => canWrite && !nestedSelection && selectedItemIds.length > 1
    && Boolean(planLineConnections(allItems, selectedItemIds)?.length), [allItems, canWrite, nestedSelection, selectedItemIds]);

  const captureSelection = () => {
    const source = stateRef.current;
    const ids: string[] = [...selectedItemIds];
    const idSet = new Set(ids);
    const isCurrent = () => {
      const current = stateRef.current;
      return current?.canWriteBoardItems && !current.nestedSelection
        && current.boardIdentity === source?.boardIdentity && current.actorIdentity === source?.actorIdentity
        && current.selectedItemIds.length === ids.length && current.selectedItemIds.every((id: string) => idSet.has(id));
    };
    return { source, ids, idSet, isCurrent };
  };

  const align = async (direction: SelectionAlignment) => {
    const { ids, isCurrent } = captureSelection();
    if (!canAlign || !isCurrent()) return;
    if (await finishActiveEditor() === false || !isCurrent()) return;
    const current = stateRef.current;
    const promotions = captureLegacyLineCurves(current.allItems, ids, {
      board: current.boardRef.current, transform: current.transform, getDimensions: getItemDimensions,
      cache: columnLineCache, interfaceScale
    });
    setAllItems((previous: any[]) => {
      if (!isCurrent()) return previous;
      const selection = getSelection(indexSelectionItems(previous), ids);
      if (selection.length !== ids.length || !selection.every(canAlignCanvasItem)) return previous;
      const distribute = direction === 'horizontal' || direction === 'vertical';
      if (distribute && selection.length < 3) return previous;
      const isHorizontal = ['left', 'center', 'right', 'horizontal'].includes(direction);
      const axis = isHorizontal ? 'x' : 'y';
      const size = isHorizontal ? 'width' : 'height';
      const boxes = selection.map(item => ({ item, start: item[axis], length: getItemDimensions(item)[size] }));
      if (boxes.some(box => !Number.isFinite(box.start) || !Number.isFinite(box.length) || box.length <= 0)) return previous;
      const start = Math.min(...boxes.map(box => box.start));
      const end = Math.max(...boxes.map(box => box.start + box.length));
      const positions = new Map<string, number>();
      if (distribute) {
        boxes.sort((a, b) => a.start - b.start);
        const last = boxes[boxes.length - 1];
        const span = last.start + last.length - start;
        const gap = (span - boxes.reduce((sum, box) => sum + box.length, 0)) / (boxes.length - 1);
        let cursor = start;
        for (const box of boxes) {
          positions.set(box.item.id, box === last ? last.start : cursor);
          cursor += box.length + gap;
        }
      } else {
        for (const box of boxes) {
          const position = direction === 'left' || direction === 'top' ? start
            : direction === 'right' || direction === 'bottom' ? end - box.length
              : (start + end - box.length) / 2;
          positions.set(box.item.id, position);
        }
      }
      if (boxes.every(box => positions.get(box.item.id) === box.start)) return previous;
      return applyLegacyLineCurves(previous, promotions).map((item: any) => positions.has(item.id)
        ? { ...item, [axis]: positions.get(item.id) } : item);
    });
  };

  const copyToDocument = async () => {
    const selection = captureSelection();
    const { source } = selection;
    const ids = resolvedGroup ? resolvedGroup.cards.map(card => card.id) : selection.ids;
    const isCurrent = () => {
      if (!nestedGroup) return selection.isCurrent();
      const live = stateRef.current;
      return live?.canWriteBoardItems && live.boardIdentity === source?.boardIdentity
        && live.actorIdentity === source?.actorIdentity && sameNestedCommandSelection(nestedGroup, live.nestedSelection);
    };
    if (!canCopyToDocument || !isCurrent()) return;
    closeContextMenu();
    try {
      if (await finishActiveEditor(source.boardIdentity) === false || !isCurrent()) return;
      await coordinator.flush();
      if (!isCurrent()) return;
      if (coordinator.status !== 'saved' || coordinator.hasPending) {
        throw new Error(coordinator.error || 'Save the pending board changes before copying the notes.');
      }
      const added = setAllItems((previous: any[]) => {
        if (!isCurrent()) return previous;
        if (previous.length >= MAX_BOARD_ITEMS) throw new Error('This board has reached its item limit.');
        const notes = nestedGroup ? resolveNestedCommandSelection(previous, nestedGroup)?.cards ?? []
          : previous.filter(item => selection.idSet.has(item.id));
        if (notes.length !== ids.length) throw new Error('Some selected notes are no longer available.');
        return [createDocumentFromNotes(notes, Boolean(nestedGroup)), ...previous];
      });
      if (!added || !isCurrent()) return;
      onDocumentCopied();
      await coordinator.flush();
      if (!isCurrent()) return;
      if (coordinator.status === 'saved' && !coordinator.hasPending) {
        onNotice('The new document is in Unsorted. The original notes are still on the board.');
      } else {
        onNotice(coordinator.error || 'The new document is in Unsorted and has not saved yet.');
      }
    } catch (error) {
      if (isCurrent()) onNotice(error instanceof Error ? error.message : 'The notes could not be copied.');
    }
  };

  const react = async (emoji: string) => {
    const { source, ids, isCurrent } = captureSelection();
    if (!canWrite || !selectedNotes) return false;
    if (nestedNotes) {
      const selectionIsCurrent = () => {
        const live = stateRef.current;
        return Boolean(live?.canWriteBoardItems && live.boardIdentity === source?.boardIdentity
          && live.actorIdentity === source?.actorIdentity && sameNestedCommandSelection(nestedSelection, live.nestedSelection));
      };
      if (!selectionIsCurrent() || await finishActiveEditor() === false || !selectionIsCurrent()) return false;
      return coordinator.runSelectionReaction(source.boardKey, nestedNotes.cards.map(card => card.id),
        emoji, source.actorId, selectionIsCurrent, nestedNotes.placements);
    }
    if (!isCurrent() || await finishActiveEditor() === false || !isCurrent()) return false;
    return coordinator.runSelectionReaction(source.boardKey, ids, emoji, source.actorId, isCurrent);
  };

  const movableItems = nestedGroup
    ? resolvedGroup && !resolvedGroup.hasLockedContainer && contextSelection.every(isMovable)
      ? resolvedGroup.entries.map(({ item, containerId }) => ({ itemId: item.id, containerId })) : []
    : contextMenu.columnId
    ? !contextContainer?.data?.locked && contextSelection.every(isMovable)
      ? contextSelection.map(item => ({ itemId: item.id, containerId: contextMenu.columnId })) : []
    : contextItem && selected.length && selected.every(isMovable)
      ? selected.map(item => ({ itemId: item.id })) : [];
  const canMove = canWrite && movableItems.length > 0;
  const openMovePicker = () => {
    const view = stateRef.current;
    if (!canMove || !view?.canWriteBoardItems || (nestedGroup && !sameNestedCommandSelection(nestedGroup, view.nestedSelection))) return;
    setMovePicker({ x: contextMenu.x, y: contextMenu.y, boardIdentity: view.boardIdentity, actorIdentity: view.actorIdentity, items: movableItems });
    closeContextMenu();
  };

  const chooseMoveBoard = async (boardId: string) => {
    const request = movePicker;
    closeMovePicker();
    if (!request) return;
    try {
      if (await finishActiveEditor() === false) return;
      const current = stateRef.current;
      if (!current?.canWriteBoardItems || current.boardIdentity !== request.boardIdentity || current.actorIdentity !== request.actorIdentity) return;
      const valid = request.items.every(({ itemId, containerId }) => {
        const item = current.allItems.find((candidate: any) => candidate.id === (containerId || itemId));
        return containerId ? !item?.data?.locked && item?.type === 'column'
          && isMovable(item.data.cards?.find((card: any) => card.id === itemId)) : isMovable(item);
      });
      if (!valid) { onNotice('Some selected items can no longer be moved.'); return; }
      await moveToBoard({ items: request.items, boardId });
    } catch (error) {
      onNotice(error instanceof Error ? error.message : 'The selected items could not be moved.');
    }
  };

  return {
    contextItem, contextSelection,
    nestedGroupHasLockedContainer: resolvedGroup?.hasLockedContainer ?? false,
    contextSelectionHasUnsorted: contextSelection.some(item => itemSection(item) === SECTION_UNSORTED),
    contextSelectionCanGroup: !nestedGroup && !contextMenu.columnId && contextSelection.length > 0
      && contextSelection.every(item => canBeColumnCard(item) && !item.data?.locked),
    contextSelectionAllLocked: contextSelection.length > 0 && contextSelection.every(item => item.data?.locked === true),
    contextSelectionCanStack: !nestedGroup && !contextMenu.columnId && contextSelection.some(isMovable)
      && contextSelection.every(item => itemSection(item) === SECTION_CANVAS),
    selectedNotes, canAlign, canConnect, align, react,
    copyToDocument: canCopyToDocument ? copyToDocument : undefined,
    movePicker: movePicker?.boardIdentity === boardIdentity && canWrite ? movePicker : null,
    openMovePicker: canMove ? openMovePicker : undefined, closeMovePicker, chooseMoveBoard
  };
}
