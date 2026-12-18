import { useState, useCallback } from 'react';
import { SECTION_CANVAS, SECTION_UNSORTED, itemSection } from '../../shared/domain/itemSections';
import { keepSectionRenderableArrows } from '../../shared/domain/boardItems';
import { hasItemCapability } from '../../shared/domain/itemTypes';
import { insertUnsortedItems } from './workspaceDrop';

interface WorkspaceUnsortedDropOptions {
  itemPresentationActorIdentity: string | null;
  coordinatorBoardKey: string;
  isReadOnly: boolean;
  boardLoaded: boolean;
  stateRef: React.RefObject<any>;
  setAllItems: (updater: any, imported?: boolean) => any;
  setSelectedItemIds: React.Dispatch<any>;
}

export function useWorkspaceUnsortedDrop({
  itemPresentationActorIdentity, coordinatorBoardKey, isReadOnly, boardLoaded, stateRef, setAllItems,
  setSelectedItemIds
}: WorkspaceUnsortedDropOptions) {
  const [unsortedReveal, setUnsortedReveal] = useState<{
    boardKey: string; actor: string; id: string; columnId?: string;
  } | null>(null);
  const revealUnsortedDrop = useCallback((id: string, columnId?: string) => {
    if (itemPresentationActorIdentity) {
      setUnsortedReveal({ boardKey: coordinatorBoardKey, actor: itemPresentationActorIdentity, id, columnId });
    }
  }, [coordinatorBoardKey, itemPresentationActorIdentity]);

  // Moves eligible items into Unsorted and removes dangling canvas arrows.
  const moveItemsToUnsorted = useCallback((ids: string[], beforeId: any = undefined, preserveGroup = false, reveal = false) => {
    if (isReadOnly || !boardLoaded) return;
    const idSet = new Set<any>(ids);
    const expectedBoardKey = coordinatorBoardKey;
    const expectedActor = itemPresentationActorIdentity;
    const current: any = stateRef.current;
    if (!current || current.boardKey !== expectedBoardKey || current.loadedBoardKey !== expectedBoardKey
      || current.actorIdentity !== expectedActor || current.isReadOnly || !current.boardLoaded) return;
    const moved = current.allItems.filter((i: any) => idSet.has(i.id)
      && (itemSection(i) === SECTION_UNSORTED || hasItemCapability(i, 'unsorted'))
      && !i.data?.locked && [SECTION_CANVAS, SECTION_UNSORTED].includes(itemSection(i)));
    if (!preserveGroup && moved.length === 0) return;
    const movedIds = preserveGroup ? idSet : new Set<any>(moved.map((i: any) => i.id));
    const updated = setAllItems((prev: any[]) => {
      const live: any = stateRef.current;
      if (!live || live.boardKey !== expectedBoardKey || live.loadedBoardKey !== expectedBoardKey
        || live.actorIdentity !== expectedActor || live.isReadOnly || !live.boardLoaded) return prev;
      const liveMoved = prev.filter((item: any) => movedIds.has(item.id)
        && (itemSection(item) === SECTION_UNSORTED || hasItemCapability(item, 'unsorted'))
        && !item.data?.locked && [SECTION_CANVAS, SECTION_UNSORTED].includes(itemSection(item)));
      if (liveMoved.length !== movedIds.size) return prev;
      if (beforeId === undefined) {
        if (liveMoved.every((item: any) => itemSection(item) === SECTION_UNSORTED)) return prev;
        return keepSectionRenderableArrows(prev.map((item: any) => movedIds.has(item.id)
          ? itemSection(item) === SECTION_UNSORTED ? item : { ...item, section: SECTION_UNSORTED }
          : item));
      }
      if (!preserveGroup) return insertUnsortedItems(prev, liveMoved, movedIds, beforeId);
      const byId = new Map(liveMoved.map(item => [item.id, item]));
      return insertUnsortedItems(prev, ids.map(id => byId.get(id)), movedIds, beforeId);
    });
    if (!preserveGroup || updated) setSelectedItemIds(preserveGroup ? ids : []);
    const revealedId = preserveGroup ? ids[0] : moved[0]?.id;
    if (updated && reveal && revealedId) revealUnsortedDrop(revealedId);
    return updated;
  }, [boardLoaded, coordinatorBoardKey, isReadOnly, itemPresentationActorIdentity, revealUnsortedDrop, setAllItems, setSelectedItemIds, stateRef]);

  return {
    moveItemsToUnsorted, revealUnsortedDrop, setUnsortedReveal, unsortedReveal
  };
}
