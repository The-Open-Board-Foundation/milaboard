import { storedContainerTitle } from '../../shared/domain/containerContent';
import { walkBoardItemTree } from '../../shared/domain/boardItems';
import { containerMode, isColumnContainer, isContainerPlacement } from './container-mode';

const keyOf = (boardId: any, itemId: any) => `${boardId}\u0000${itemId}`;
const parse = (value: any) => {
  try { return JSON.parse(value); } catch { return null; }
};

export const mapTrashRows = (rows: any) => new Map<any, any>(rows.map((row: any) => [keyOf(row.board_id, row.item_id), row]));

// A thread can move to another card in the same operation that removes its
// old host. The Trash copy must not claim a thread that is still active.
const withoutTransferredComments = (item: any, activeThreadIds: any) => {
  if (!item?.data || typeof item.data !== 'object') return item;
  const data = { ...item.data };
  if (Array.isArray(data.attachedComments)) {
    data.attachedComments = data.attachedComments.filter((thread: any) => !activeThreadIds.has(thread.id));
  }
  if (Array.isArray(data.cards)) data.cards = data.cards.map((card: any) => withoutTransferredComments(card, activeThreadIds));
  return { ...item, data };
};

function applyInverseTrashRecords(ctx: any, desired: Map<any, any>, add: (record: any) => void) {
  if (ctx.restoreTrashRecords) {
    for (const [key, snapshot] of ctx.restoreTrashRecords) {
      const current = desired.get(key);
      if (!snapshot) {
        if (current) add({ ...current, trash_state: 'inactive' });
      } else {
        const deletedRevision = Math.max(current?.deleted_revision || 0, snapshot.deleted_revision || 0);
        add({ ...snapshot, deleted_revision: deletedRevision });
      }
    }
  }
}

function applyRestoredTrashState(ctx: any, desired: Map<any, any>, add: (record: any) => void) {
  const restoreGroups = ctx.restoredTrashRoots || new Set<any>();
  for (const member of desired.values()) {
    if (member.trash_state !== 'active'
        || !restoreGroups.has(keyOf(member.board_id, member.deletion_root_id || member.item_id))) continue;
    add({ ...member, trash_state: 'restored' });
    const payload = member.payload_json ? parse(member.payload_json) : null;
    if (payload?.type === 'column') for (const card of payload.data?.cards || []) ctx.restoredItemIds.add(card.id);
  }

  applyInverseTrashRecords(ctx, desired, add);

}

function collectRestoredTrashItems(ctx: any) {
  const restoredActiveItemIds = new Set<any>();
  const attachedThreadIds = new Set<any>();
  for (const rows of ctx.items.values()) {
    for (const entry of walkBoardItemTree(rows)) {
      if (entry.kind === 'attached-comment' && entry.item?.type === 'comment') attachedThreadIds.add(entry.item.id);
    }
  }
  if (ctx.restoreTrashRecords) {
    for (const snapshot of ctx.restoreTrashRecords.values()) {
      if (snapshot?.trash_state === 'active') restoredActiveItemIds.add(snapshot.item_id);
    }
  }
  return { restoredActiveItemIds, attachedThreadIds };
}

function findDeletedItemPosition(ctx: any, previous: any, id: any) {
  const position = previous.containerId
    ? (ctx.before.get(previous.boardId)?.find((row: any) => row.id === previous.containerId)?.data?.cards || []).findIndex((card: any) => card.id === id)
    : ctx.before.get(previous.boardId)?.findIndex((row: any) => row.id === id);
  return position;
}

export const deriveTrashLifecycle = (ctx: any, beforeIndex: any, nextIndex: any) => {
  const desired = new Map<any, any>(ctx.trashRecords);
  const changed = new Set<any>();
  const add = (record: any) => {
    const key = keyOf(record.board_id, record.item_id);
    desired.set(key, record);
    changed.add(key);
  };

  // Undo can remove a restored item from its destination while restoring its
  // original active tombstone on another board. In that case, the inverse
  // record is the authoritative trash location. Do not create a second active
  // tombstone at the destination.
  const { restoredActiveItemIds, attachedThreadIds } = collectRestoredTrashItems(ctx);
  for (const [id, previous] of beforeIndex) {
    if (nextIndex.has(id)) continue;
    if (previous.item.type === 'comment' && attachedThreadIds.has(id)) continue;
    if (restoredActiveItemIds.has(id)) continue;
    const parentRemoved = previous.containerId && !nextIndex.has(previous.containerId);
    const deletionRootId = parentRemoved ? previous.containerId : id;
    const position = findDeletedItemPosition(ctx, previous, id);
    const prior = desired.get(keyOf(previous.boardId, id));
    add({
      ...prior, board_id: previous.boardId, item_id: id,
      trash_state: 'active', container_item_id: previous.containerId || null,
      position: Math.max(0, position ?? 0), deletion_root_id: deletionRootId,
      payload_json: JSON.stringify(withoutTransferredComments(previous.item, attachedThreadIds)), deleted_by: ctx.actor,
      deleted_at: new Date().toISOString(),
      deleted_revision: Math.max(prior?.deleted_revision || 0, previous.revision || 0) + 1
    });
  }

  applyRestoredTrashState(ctx, desired, add);
  return { desired, changed };
};

export const buildTrashPlacements = (records: any, boards: any) => {
  const placements = new Map<any, any>();
  for (const record of records.values()) {
    if (record.trash_state !== 'active' || (record.deletion_root_id && record.deletion_root_id !== record.item_id)) continue;
    const item = parse(record.payload_json);
    const place = (candidate: any) => {
      const board = candidate && boards.get(candidate.id);
      if (!isContainerPlacement(candidate, board)) return;
      placements.set(candidate.id, {
        parentBoardId: record.board_id,
        title: storedContainerTitle(isColumnContainer(board) ? candidate.data?.title : candidate.data?.label),
        containerMode: containerMode(board),
        deletedAt: record.deleted_at
      });
    };
    place(item);
    if (item?.type === 'column') for (const card of item.data?.cards || []) place(card);
  }
  return placements;
};

export const inverseTrashRecords = (before: any, changed: any) => Object.fromEntries([...changed].map(key => [
  key,
  before.has(key) ? before.get(key) : null
]));
