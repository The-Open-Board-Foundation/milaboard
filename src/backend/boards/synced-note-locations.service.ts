import { DEFAULT_BOARD_COLOR, DEFAULT_BOARD_ICON, getBoardTitle } from '../../shared/domain/containerContent';
import { db } from '../database/connection';
import { getBoardAccess, resolveBoardForUser } from './access.service';
import { loadOwnerBoardGraph } from './board-graph.repository';
import { getSyncedNoteGroupForNote, listSyncedNoteMembers } from './synced-notes.repository';

const hasLiveNotePlacement = (items: any, noteId: any) => (items || []).some((item: any) =>
  ['note', 'document'].includes(item?.type) && item.id === noteId
  || item?.type === 'column' && Array.isArray(item.data?.cards)
    && item.data.cards.some((card: any) => ['note', 'document'].includes(card?.type) && card.id === noteId));

function getLiveSyncedNoteBoard(boards: Map<any, any>, boardId: any, ownerId: any) {
  const board = boards.get(boardId);
  if (!board || board.trashed_at || board.container_mode === 'column') return null;
  const ownerAccess = getBoardAccess(ownerId, boardId);
  if (!ownerAccess || ownerAccess.ownerId !== ownerId || ownerAccess.trashed || ownerAccess.containerMode === 'column') return null;
  return board;
}

function collectSyncedNotePlacements(boards: Map<any, any>, items: Map<any, any>, group: any) {
  const placements: any[] = [];
  const memberIds = new Set<any>(listSyncedNoteMembers(group.id));
  for (const [boardId, boardItems] of items) {
    const board = getLiveSyncedNoteBoard(boards, boardId, group.owner_user_id);
    if (!board) continue;
    const add = (note: any) => {
      if (memberIds.has(note.id)) placements.push({ noteId: note.id, boardId, boardTitle: board.kind === 'home' ? 'Home' : getBoardTitle(board.title) });
    };
    for (const item of boardItems) {
      if (['note', 'document'].includes(item.type)) add(item);
      if (item.type === 'column' && Array.isArray(item.data?.cards)) {
        for (const card of item.data.cards) if (['note', 'document'].includes(card?.type)) add(card);
      }
    }
  }
  return placements;
}

function addSyncedNoteBoardMetadata(visible: any[], boards: Map<any, any>, items: Map<any, any>) {
  const visibleBoardIds = new Set<any>(visible.map(location => location.boardId));
  const boardReferenceMetadata = new Map<any, any>();
  for (const boardItems of items.values()) {
    const addBoardReference = (item: any) => {
      if (item?.type !== 'board' || !visibleBoardIds.has(item.id) || boardReferenceMetadata.has(item.id)) return;
      const data = item.data && typeof item.data === 'object' && !Array.isArray(item.data) ? item.data : {};
      boardReferenceMetadata.set(item.id, {
        boardIcon: data.icon || DEFAULT_BOARD_ICON,
        boardColor: data.color || DEFAULT_BOARD_COLOR
      });
    };
    for (const item of boardItems) {
      addBoardReference(item);
      if (item.type === 'column' && Array.isArray(item.data?.cards)) item.data.cards.forEach(addBoardReference);
    }
  }
  for (const location of visible) {
    const metadata = boards.get(location.boardId)?.kind === 'home'
      ? { boardIcon: 'home', boardColor: null }
      : boardReferenceMetadata.get(location.boardId) || { boardIcon: DEFAULT_BOARD_ICON, boardColor: DEFAULT_BOARD_COLOR };
    Object.assign(location, metadata);
  }
}

export const getSyncedNoteLocations = db.transaction((actorId, noteId, requestedSourceBoardId) => {
  const sourceAccess = resolveBoardForUser(actorId, requestedSourceBoardId);
  if (!sourceAccess || sourceAccess.trashed || sourceAccess.containerMode === 'column') return null;

  const group = getSyncedNoteGroupForNote(noteId);
  if (!group || group.owner_user_id !== sourceAccess.ownerId) return null;

  const { boards, items } = loadOwnerBoardGraph(db, group.owner_user_id);
  const sourceBoard = boards.get(sourceAccess.boardId);
  const sourceItems = items.get(sourceAccess.boardId);
  if (!sourceBoard || sourceBoard.trashed_at || !sourceItems || !hasLiveNotePlacement(sourceItems, noteId)) return null;

  const placements = collectSyncedNotePlacements(boards, items, group);
  let hasInaccessibleCopies = false;
  const visible = placements.filter(location => {
    const access = getBoardAccess(actorId, location.boardId);
    const isVisible = access && access.ownerId === group.owner_user_id && !access.trashed && access.containerMode !== 'column';
    if (!isVisible) hasInaccessibleCopies = true;
    return isVisible;
  });

  addSyncedNoteBoardMetadata(visible, boards, items);
  visible.sort((left, right) => Number(right.boardId === sourceAccess.boardId) - Number(left.boardId === sourceAccess.boardId)
    || left.boardTitle.localeCompare(right.boardTitle)
    || left.boardId.localeCompare(right.boardId)
    || left.noteId.localeCompare(right.noteId));

  return { locations: visible, hasInaccessibleCopies };
});
