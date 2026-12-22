import { isSharedBoardShortcut } from '../../../shared/domain/sharedBoardShortcut';
import { itemSection } from '../../../shared/domain/itemSections';
import { normalizeItemContent } from '../../../shared/domain/itemContent';
import { fail, object } from './operationGuards';
import { loadOwnerBoardGraph } from '../board-graph.repository';
import { db } from '../../database/connection';
import { getSyncedNoteGroupForNote } from '../synced-notes.repository';
import { mapTrashRows } from '../trash-lifecycle';
import { listActiveOwnerTrash } from '../trash.repository';
import { isContainerPlacement } from '../container-mode';
import { supportsAttachedComments } from '../../../shared/domain/itemTypes';

export const equal = (a: any, b: any) => JSON.stringify(a) === JSON.stringify(b);
export const content = (item: any, { topLevel = true }: any = {}) => ({ id: item.id, type: item.type, x: item.x, y: item.y,
  ...(topLevel ? { section: itemSection(item) } : {}), data: item.data });
export const canonicalItemContent = (item: any) => {
  const normalized = normalizeItemContent(item);
  if (!normalized) fail('Invalid card content.', 400);
  return normalized;
};
export const cards = (item: any) => item.type === 'column' && Array.isArray(item.data?.cards) ? item.data.cards : [];

export function loadContext(actor: any, root: any, owner: any, shared = false, scoped = false) {
  const { boards, items } = loadOwnerBoardGraph(db, owner, scoped ? [root] : undefined);
  if (scoped) {
    const ids = [...indexGraph(items).keys()];
    for (const id of ids) {
      const group = getSyncedNoteGroupForNote(id);
      if (!group) continue;
      const partners = db.query(`SELECT DISTINCT i.board_id FROM board_items_v2 i
        JOIN boards_v2 b ON b.id = i.board_id
        WHERE b.owner_user_id = ? AND (i.id IN (SELECT note_id FROM synced_note_members WHERE group_id = ?)
          OR (i.type = 'column' AND EXISTS (SELECT 1 FROM json_each(i.data, '$.cards') card
            JOIN synced_note_members m ON m.note_id = json_extract(card.value, '$.id') WHERE m.group_id = ?)))`)
        .all(owner, group.id, group.id).map((row: any) => row.board_id)
        .filter((id: any) => !items.has(id));
      if (partners.length) {
        const loaded = loadOwnerBoardGraph(db, owner, partners);
        for (const [boardId, rows] of loaded.items) items.set(boardId, rows);
      }
    }
  }
  const trashRecords = scoped ? new Map<any, any>() : mapTrashRows(listActiveOwnerTrash(db, owner));
  return { actor, root, owner, shared, scoped, boards, items, trashRecords,
    // Keep immutable before snapshots as references to the original rows. touch()
    // gives each mutated board its own rows and board record on first access.
    before: new Map<any, any>(items), beforeBoards: new Map<any, any>(boards), writableItems: new Set<any>(), writableBoards: new Set<any>(),
    touched: new Set<any>(), syncedOnlyBoards: new Set<any>(), syncedEffects: [] as any, pendingSyncedWrites: [] as any, syncedGroupIds: new Set<any>(), syncedNoteIds: new Set<any>(), restoredItemIds: new Set<any>(), restoredItemSnapshots: new Map<any, any>(), restoredTrashRoots: new Set<any>(),
    trustedCloneSnapshots: new Map<any, any>(), trustedCloneMentionSources: new Map<any, any>(), createdBoardIds: new Set<any>(), promotedContainerIds: new Set<any>(), attachmentRows: new Map<any, any>(),
    authorizedAttachmentSources: new Map<any, any>(), authorizedCommentMessages: new Map<any, any>(), authorizedAttachedCommentDeletes: new Set<any>(), authorizedAttachedCommentDetaches: new Set<any>(), authorizedItemReactions: new Map<any, any>(),
    authorizedTaskAssignments: new Map<any, any>(), authorizedTaskAssignmentVisibility: new Map<any, any>(), trustedCloneAccessBoards: new Map<any, any>(), restore: false };
}

export function indexGraph(items: any) {
  const result = new Map<any, any>();
  for (const [boardId, rows] of items) for (const row of rows) {
    result.set(row.id, { item: row, boardId, containerId: null, revision: row.revision });
    for (const card of cards(row)) {
      if (!object(card) || typeof card.id !== 'string' || !object(card.data)) fail('Invalid column card.', 400);
      result.set(card.id, { item: card, boardId, containerId: row.id, revision: row.revision });
    }
  }
  return result;
}

export function collectEntityEntries(itemsByBoard: any, boards: any) {
  const entries = new Map<any, any>();
  const add = (id: any, kind: any) => {
    if (typeof id !== 'string' || !id) fail('An entity ID is invalid.', 400);
    const previous = entries.get(id);
    if (previous && (kind !== 'board' || previous !== 'board')) fail('Entity IDs must be unique.', 409);
    entries.set(id, kind);
  };
  for (const board of boards.values()) add(board.id, 'board');
  const seen = new WeakSet();
  const visit = (entity: any, kindOverride: any = null) => {
    if (!object(entity) || seen.has(entity)) return;
    seen.add(entity);
    const kind = kindOverride || ((entity.type === 'board' && !isSharedBoardShortcut(entity)) || isContainerPlacement(entity, boards.get(entity.id)) ? 'board' : 'item');
    if (entity.id !== undefined) add(entity.id, kind);
    const data = object(entity.data) ? entity.data : null;
    const childCards = Array.isArray(data?.cards) ? data.cards : Array.isArray(entity.cards) ? entity.cards : [];
    for (const card of childCards) visit(card);
    if (supportsAttachedComments(entity) && Array.isArray(data?.attachedComments)) {
      for (const thread of data.attachedComments) visit(thread);
    }
  };
  for (const rows of itemsByBoard.values()) for (const item of rows || []) visit(item);
  return entries;
}

export function boardItemPlacements(itemsByBoard: any) {
  const placements = new Map<any, any>();
  const add = (item: any, boardId: any, containerId: any = null) => {
    if (item.type !== 'board' || isSharedBoardShortcut(item)) return;
    const rows = placements.get(item.id) || [];
    rows.push({ boardId, containerId, item });
    placements.set(item.id, rows);
  };
  for (const [boardId, rows] of itemsByBoard) for (const row of rows) {
    add(row, boardId);
    for (const card of cards(row)) add(card, boardId, row.id);
  }
  return placements;
}
