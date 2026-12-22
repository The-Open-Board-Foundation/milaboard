import { isSharedBoardShortcut } from '../../shared/domain/sharedBoardShortcut';
import { createHash } from 'node:crypto';
import { validateItemData } from '../../shared/domain/itemValidation';
import { collectAttachmentReferences } from '../../shared/domain/attachmentReferences';
import { loadOwnerBoardGraph } from './board-graph.repository';
import { validateOperationGraph } from './operation-graph';
import { buildTrashPlacements, mapTrashRows } from './trash-lifecycle';
import { listRetiredBoardIds } from './entity-ids.repository';
import { trashExpiryTime } from '../../shared/domain/trashRetention';
import { isContainerPlacement } from './container-mode';

const fail = (message = 'Saved trash is inconsistent. Reload the board.', status = 409) => {
  throw Object.assign(new Error(message), { status });
};
const keyOf = (row: any) => `${row.board_id}\0${row.item_id}`;
const isRoot = (row: any) => !row.deletion_root_id || row.deletion_root_id === row.item_id;
const children = (item: any) => item.type === 'column' && Array.isArray(item.data?.cards) ? item.data.cards : [];
const flatten = (item: any) => [item, ...children(item)];
const parseItem = (row: any) => {
  let item;
  try { item = JSON.parse(row.payload_json); } catch { fail(); }
  if (!item || item.id !== row.item_id || validateItemData(item, { nested: Boolean(row.container_item_id) })) fail();
  return item;
};

const MAX_DRAFT_SCOPE_TARGETS = 10_000;
const isDraftRootTarget = (root: any) => root && typeof root.boardId === 'string' && root.boardId
  && typeof root.itemId === 'string' && root.itemId
  && (root.containerId === null || typeof root.containerId === 'string' && root.containerId);

// Include every tombstone row that purge deletes. Historical copies may keep
// an item's prior board and nested-container scope after it moves elsewhere.
const buildDraftScopeTargets = (actorId: any, owners: any, getAccess: any) => {
  const targets = { complete: true, roots: [] as any, boardScopes: [] as any };
  const boardScopes = new Set<any>();
  const scopeFor = (boardId: any) => {
    const access = getAccess(actorId, boardId);
    if (!access || !['owner', 'editor'].includes(access.role) || access.boardId !== boardId) {
      targets.complete = false;
      return [];
    }
    // An owner can open the same board through its shared route. Include both
    // actor-local namespaces so a draft created through either route blocks purge.
    return access.role === 'owner' ? [boardId, `shared:${boardId}`] : [`shared:${boardId}`];
  };

  for (const owner of owners) {
    for (const root of owner.draftRootTargets || []) {
      if (!isDraftRootTarget(root)) {
        targets.complete = false;
        continue;
      }
      for (const boardScope of scopeFor(root.boardId)) {
        targets.roots.push({ boardScope, itemId: root.itemId, containerId: root.containerId });
      }
      if (targets.roots.length + boardScopes.size > MAX_DRAFT_SCOPE_TARGETS) {
        targets.complete = false;
        break;
      }
    }
    if (!targets.complete) break;
  }
  if (targets.complete) {
    for (const owner of owners) {
      for (const boardId of owner.removedBoardIds || []) {
        for (const boardScope of scopeFor(boardId)) boardScopes.add(boardScope);
        if (targets.roots.length + boardScopes.size > MAX_DRAFT_SCOPE_TARGETS) {
          targets.complete = false;
          break;
        }
      }
      if (!targets.complete) break;
    }
  }
  targets.boardScopes = [...boardScopes].sort();
  targets.roots.sort((left: any, right: any) => left.boardScope.localeCompare(right.boardScope) || left.itemId.localeCompare(right.itemId));
  return targets;
};

function indexActiveTrash(active: any[], boards: Map<any, any>) {
  const snapshots = new Map<any, any>();
  const anchors = new Map<any, any>();
  const groups = new Map<any, any>();
  for (const row of active) {
    const item = parseItem(row);
    snapshots.set(keyOf(row), item);
    const groupKey = `${row.board_id}\0${row.deletion_root_id || row.item_id}`;
    if (!groups.has(groupKey)) groups.set(groupKey, []);
    groups.get(groupKey).push(row);
    if (!isRoot(row)) continue;
    for (const card of flatten(item)) {
      if ((card.type !== 'board' || isSharedBoardShortcut(card)) && !isContainerPlacement(card, boards.get(card.id))) continue;
      const board = boards.get(card.id);
      if (!board || board.kind !== 'board' || board.parent_board_id !== row.board_id
          || !board.trashed_at || anchors.has(card.id)) fail();
      anchors.set(card.id, row.board_id);
    }
  }
  return { snapshots, groups };
}

function collectRemovedBoardIds(boards: Map<any, any>, selected: any[], snapshots: Map<any, any>) {
  const descendants = new Map<any, any>();
  for (const board of boards.values()) {
    if (!board.parent_board_id) continue;
    if (!boards.has(board.parent_board_id)) fail();
    if (!descendants.has(board.parent_board_id)) descendants.set(board.parent_board_id, []);
    descendants.get(board.parent_board_id).push(board.id);
  }
  const removed = new Set<any>();
  const visitBoard = (id: any, visiting = new Set<any>()) => {
    if (visiting.has(id)) fail();
    if (removed.has(id)) return;
    const board = boards.get(id);
    if (!board || board.kind !== 'board') fail();
    visiting.add(id);
    for (const child of descendants.get(id) || []) visitBoard(child, visiting);
    visiting.delete(id);
    removed.add(id);
  };
  for (const root of selected) {
    for (const item of flatten(snapshots.get(keyOf(root)))) {
      if ((item.type === 'board' && !isSharedBoardShortcut(item)) || isContainerPlacement(item, boards.get(item.id))) visitBoard(item.id);
    }
  }
  return removed;
}

function collectRetiredTrashEntries(selected: any[], active: any[], snapshots: Map<any, any>, groups: Map<any, any>, boards: Map<any, any>, items: Map<any, any>, removed: Set<any>) {
  const entries = new Map<any, any>();
  const attachments = new Set<any>();
  const affected = new Set<any>(selected.map((row: any) => row.board_id));
  const deletedKeys = new Set<any>();
  const addAttachments = (item: any) => {
    for (const ref of collectAttachmentReferences([item])) attachments.add(ref.attachmentId);
  };
  const retireItem = (item: any) => {
    for (const card of flatten(item)) {
      const kind = (card.type === 'board' && !isSharedBoardShortcut(card)) || isContainerPlacement(card, boards.get(card.id)) ? 'board' : 'item';
      if (entries.has(card.id) && entries.get(card.id) !== kind) fail();
      if (kind === 'board' && !removed.has(card.id)) fail();
      entries.set(card.id, kind);
    }
    addAttachments(item);
  };
  for (const id of removed) {
    entries.set(id, 'board');
    for (const item of items.get(id)) retireItem(item);
  }
  const selectedKeys = new Set<any>(selected.map(keyOf));
  for (const root of active.filter(isRoot)) {
    if (!selectedKeys.has(keyOf(root)) && !removed.has(root.board_id)) continue;
    const item = snapshots.get(keyOf(root));
    const groupIds = new Set<any>(flatten(item).map(card => card.id));
    for (const member of groups.get(keyOf(root)) || []) {
      if (!groupIds.has(member.item_id)) fail();
      deletedKeys.add(keyOf(member));
      retireItem(snapshots.get(keyOf(member)));
    }
    retireItem(item);
  }
  return { entries, affected, deletedKeys, attachments, addAttachments };
}

function overlapsRetiredEntries(row: any, entries: Map<any, any>) {
  let overlaps = entries.has(row.item_id);
  if (!overlaps && row.payload_json) {
    let item;
    try { item = JSON.parse(row.payload_json); } catch { fail(); }
    if (!item || typeof item !== 'object') fail();
    overlaps = [item, ...(item.type === 'column' && Array.isArray(item.data?.cards) ? item.data.cards : [])]
      .some(card => entries.has(card?.id));
  }
  return overlaps;
}

function collectOverlappingTombstones(rows: any[], removed: Set<any>, entries: Map<any, any>, deletedKeys: Set<any>, affected: Set<any>, addAttachments: (item: any) => void) {
  for (const row of rows) {
    if (removed.has(row.board_id)) {
      deletedKeys.add(keyOf(row));
      // Old inactive rows need not have a payload. They are removed by cascade.
      if (row.payload_json) {
        try { addAttachments(JSON.parse(row.payload_json)); } catch { fail(); }
      }
      continue;
    }
    const overlaps = overlapsRetiredEntries(row, entries);
    if (!overlaps) continue;
    if (row.trash_state === 'active' && !deletedKeys.has(keyOf(row))) fail();
    deletedKeys.add(keyOf(row));
    affected.add(row.board_id);
  }
}

function collectHistoricalTrashCopies(items: Map<any, any>, rows: any[], active: any[], removed: Set<any>, entries: Map<any, any>, deletedKeys: Set<any>, affected: Set<any>, addAttachments: (item: any) => void) {
  // Historical snapshots can follow an item after it moves to another board.
  // Delete these copies, but never retire a live item outside the removed tree.
  for (const [boardId, boardItems] of items) {
    if (removed.has(boardId)) continue;
    for (const item of boardItems) {
      if (flatten(item).some(card => entries.has(card.id))) fail();
      if (flatten(item).some(card => card.type === 'shortcut' && removed.has(card.data?.targetBoardId))) affected.add(boardId);
    }
  }
  collectOverlappingTombstones(rows, removed, entries, deletedKeys, affected, addAttachments);
  // A deleted group member without a root is corrupt; do not silently lose it.
  for (const row of active) {
    if (removed.has(row.board_id) && !entries.has(row.item_id)) fail();
  }
}

// Keep selection separate from closure. A trashed board owns both live content
// and saved trash below it; its parent anchor is the authority for that subtree.
const buildOwnerClosure = (db: any, ownerId: any, selected: any) => {
  const { boards, items } = loadOwnerBoardGraph(db, ownerId);
  const rows = db.query(`SELECT t.* FROM item_tombstones t JOIN boards_v2 b ON b.id=t.board_id
    WHERE b.owner_user_id=? ORDER BY t.board_id,t.item_id`).all(ownerId);
  const active = rows.filter((row: any) => row.trash_state === 'active');
  const { snapshots, groups } = indexActiveTrash(active, boards);
  const graph = validateOperationGraph({ itemsByBoard: items, boards,
    unavailableShortcutTargets: listRetiredBoardIds(db, ownerId),
    trashPlacements: buildTrashPlacements(mapTrashRows(active), boards) });
  for (const [id, derived] of graph.boards) {
    if ((derived.parentBoardId || null) !== (boards.get(id).parent_board_id || null)) fail();
  }

  const removed = collectRemovedBoardIds(boards, selected, snapshots);
  const { entries, affected, deletedKeys, attachments, addAttachments } = collectRetiredTrashEntries(selected, active, snapshots, groups, boards, items, removed);
  collectHistoricalTrashCopies(items, rows, active, removed, entries, deletedKeys, affected, addAttachments);
  for (const id of removed) affected.delete(id);
  const tombstones = rows.filter((row: any) => deletedKeys.has(keyOf(row)));
  const boardVersions = [...new Set<any>([...affected, ...removed])].sort().map(id => [id, boards.get(id).revision]);
  return {
    ownerId,
    retiredEntries: [...entries].sort(([a], [b]) => a.localeCompare(b)).map(([id, kind]) => ({ id, kind })),
    removedBoardIds: [...removed].sort(),
    affectedBoardIds: [...affected].sort(),
    attachmentIds: [...attachments].sort(),
    tombstoneKeys: tombstones.map((row: any) => ({ boardId: row.board_id, itemId: row.item_id })),
    draftRootTargets: tombstones.map((row: any) => ({
      boardId: row.board_id, itemId: row.item_id,
      containerId: row.container_item_id === null ? null : row.container_item_id
    })),
    fingerprintData: { tombstones, boardVersions }
  };
};

function listPurgeCandidates(db: any, actorId: any, scope: any, getAccess: any) {
  let candidates;
  if (scope?.kind === 'mine') {
    candidates = db.query(`SELECT t.*,b.owner_user_id FROM item_tombstones t JOIN boards_v2 b ON b.id=t.board_id
      WHERE t.trash_state='active' AND t.deleted_by=?
      AND (t.deletion_root_id IS NULL OR t.deletion_root_id=t.item_id)
      ORDER BY t.board_id,t.item_id`).all(actorId);
  } else if (scope?.kind === 'others') {
    const access = getAccess(actorId, scope.boardId);
    if (!access || (!scope.shared && access.role !== 'owner')) fail('Board was not found.', 404);
    if (!['owner', 'editor'].includes(access.role)) fail('Forbidden', 403);
    if (access.readOnly) fail('This board is read-only.', 403);
    candidates = db.query(`SELECT t.*,b.owner_user_id FROM item_tombstones t JOIN boards_v2 b ON b.id=t.board_id
      WHERE t.board_id=? AND t.trash_state='active' AND (t.deleted_by IS NULL OR t.deleted_by<>?)
      AND (t.deletion_root_id IS NULL OR t.deletion_root_id=t.item_id)
      ORDER BY t.board_id,t.item_id`).all(scope.boardId, actorId);
  } else fail('Invalid trash scope.', 400);
  return candidates;
}

export const buildTrashPurgePlan = (db: any, actorId: any, scope: any, { getAccess = null }: any = {}) => {
  if (typeof actorId !== 'string' || typeof getAccess !== 'function') fail('Invalid trash scope.', 400);
  const candidates = listPurgeCandidates(db, actorId, scope, getAccess);
  const accessCache = new Map<any, any>();
  const selected: any[] = [];
  const blocked: any[] = [];
  for (const row of candidates) {
    if (!accessCache.has(row.board_id)) accessCache.set(row.board_id, getAccess(actorId, row.board_id));
    const access = accessCache.get(row.board_id);
    if (!access || !['owner', 'editor'].includes(access.role) || access.ownerId !== row.owner_user_id) continue;
    (access.readOnly ? blocked : selected).push(row);
  }
  const byOwner = new Map<any, any>();
  for (const row of selected) {
    if (!byOwner.has(row.owner_user_id)) byOwner.set(row.owner_user_id, []);
    byOwner.get(row.owner_user_id).push(row);
  }
  const owners = [...byOwner].sort(([a], [b]) => a.localeCompare(b))
    .map(([ownerId, roots]) => buildOwnerClosure(db, ownerId, roots));
  const removed = new Set<any>(owners.flatMap(owner => owner.removedBoardIds));
  const blockedCount = blocked.filter(row => !removed.has(row.board_id)).length;
  const draftScopeTargets = buildDraftScopeTargets(actorId, owners, getAccess);
  const fingerprint = createHash('sha256').update(JSON.stringify({ actorId, scope, selected, blockedCount,
    owners: owners.map(owner => owner.fingerprintData), draftScopeTargets })).digest('hex');
  return { fingerprint, count: selected.length, blockedCount, roots: selected, owners, draftScopeTargets };
};

// Internal maintenance only. Public routes cannot select this scope or bypass
// the writable-origin check used for manual deletion.
export const buildExpiredTrashPurgePlan = (db: any, ownerId: any, now = Date.now()) => {
  if (!Number.isFinite(now)) fail('Invalid retention time.', 400);
  const rows = db.query(`SELECT t.*,b.owner_user_id FROM item_tombstones t JOIN boards_v2 b ON b.id=t.board_id
    WHERE b.owner_user_id=? AND t.trash_state='active'
    AND (t.deletion_root_id IS NULL OR t.deletion_root_id=t.item_id)
    ORDER BY t.board_id,t.item_id`).all(ownerId);
  const roots = rows.filter((row: any) => {
    const expires = trashExpiryTime(row.deleted_at);
    return expires !== null && expires <= now;
  });
  return { count: roots.length, blockedCount: 0, roots,
    owners: roots.length ? [buildOwnerClosure(db, ownerId, roots)] : [] };
};
