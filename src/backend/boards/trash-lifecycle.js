import { storedContainerTitle } from '../../shared/domain/containerContent.js';
import { containerMode, isColumnContainer, isContainerPlacement } from './container-mode.js';

const keyOf = (boardId, itemId) => `${boardId}\u0000${itemId}`;
const parse = value => {
  try { return JSON.parse(value); } catch { return null; }
};

export const mapTrashRows = rows => new Map(rows.map(row => [keyOf(row.board_id, row.item_id), row]));

export const deriveTrashLifecycle = (ctx, beforeIndex, nextIndex) => {
  const desired = new Map(ctx.trashRecords);
  const changed = new Set();
  const add = record => {
    const key = keyOf(record.board_id, record.item_id);
    desired.set(key, record);
    changed.add(key);
  };

  // Undo can remove a restored item from its destination while restoring its
  // original active tombstone on another board. In that case, the inverse
  // record is the authoritative trash location. Do not create a second active
  // tombstone at the destination.
  const restoredActiveItemIds = new Set();
  if (ctx.restoreTrashRecords) {
    for (const snapshot of ctx.restoreTrashRecords.values()) {
      if (snapshot?.trash_state === 'active') restoredActiveItemIds.add(snapshot.item_id);
    }
  }

  for (const [id, previous] of beforeIndex) {
    if (nextIndex.has(id)) continue;
    if (restoredActiveItemIds.has(id)) continue;
    const parentRemoved = previous.containerId && !nextIndex.has(previous.containerId);
    const deletionRootId = parentRemoved ? previous.containerId : id;
    const position = previous.containerId
      ? (ctx.before.get(previous.boardId)?.find(row => row.id === previous.containerId)?.data?.cards || []).findIndex(card => card.id === id)
      : ctx.before.get(previous.boardId)?.findIndex(row => row.id === id);
    const prior = desired.get(keyOf(previous.boardId, id));
    add({
      ...(prior || {}), board_id: previous.boardId, item_id: id,
      trash_state: 'active', container_item_id: previous.containerId || null,
      position: Math.max(0, position ?? 0), deletion_root_id: deletionRootId,
      payload_json: JSON.stringify(previous.item), deleted_by: ctx.actor,
      deleted_at: new Date().toISOString(),
      deleted_revision: Math.max(prior?.deleted_revision || 0, previous.revision || 0) + 1
    });
  }

  const restoreGroups = ctx.restoredTrashRoots || new Set();
  for (const member of desired.values()) {
    if (member.trash_state !== 'active'
        || !restoreGroups.has(keyOf(member.board_id, member.deletion_root_id || member.item_id))) continue;
    add({ ...member, trash_state: 'restored' });
    const payload = member.payload_json ? parse(member.payload_json) : null;
    if (payload?.type === 'column') for (const card of payload.data?.cards || []) ctx.restoredItemIds.add(card.id);
  }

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
  return { desired, changed };
};

export const buildTrashPlacements = (records, boards) => {
  const placements = new Map();
  for (const record of records.values()) {
    if (record.trash_state !== 'active' || (record.deletion_root_id && record.deletion_root_id !== record.item_id)) continue;
    const item = parse(record.payload_json);
    const place = candidate => {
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

export const inverseTrashRecords = (before, changed) => Object.fromEntries([...changed].map(key => [
  key,
  before.has(key) ? before.get(key) : null
]));
