import {
  MAX_CLONE_SUBTREE_BOARDS,
  MAX_CLONE_SUBTREE_DATA_BYTES,
  MAX_CLONE_SUBTREE_DEPTH,
  MAX_CLONE_SUBTREE_ITEMS
} from '../../shared/domain/limits';
import { validateItemData } from '../../shared/domain/itemValidation';
import { itemSection } from '../../shared/domain/itemSections';
import { stripCommentMessageReactions } from '../../shared/domain/commentContent';
import { getEffectiveBoardColorPalette, serializeBoardColorPalette } from '../../shared/domain/boardDefaultColorPalette';

export {
  MAX_CLONE_SUBTREE_BOARDS,
  MAX_CLONE_SUBTREE_DATA_BYTES,
  MAX_CLONE_SUBTREE_DEPTH,
  MAX_CLONE_SUBTREE_ITEMS
};

const fail = (message: any, status = 409) => { throw Object.assign(new Error(message), { status }); };
const isObject = (value: any) => value !== null && typeof value === 'object' && !Array.isArray(value);
const idPattern = /^[0-9A-Za-z_-]{1,128}$/;
const bytes = (value: any) => {
  try { return Buffer.byteLength(JSON.stringify(value), 'utf8'); }
  catch { fail('The source subtree contains data that cannot be copied.', 400); }
};
const cardsOf = (item: any) => item?.type === 'column' ? item.data?.cards || [] : [];

const addBoardRevision = (map: any, board: any) => {
  if (!board || typeof board.id !== 'string' || !Number.isSafeInteger(board.revision) || board.revision < 0) {
    fail('A source board has invalid revision data.');
  }
  const previous = map.get(board.id);
  if (previous !== undefined && previous !== board.revision) fail('The source subtree changed while it was being read.');
  map.set(board.id, board.revision);
};

const findBoardPlacements = (itemsByBoard: any) => {
  const placements = new Map<any, any>();
  const add = (item: any, parentBoardId: any, containerItemId: any = null) => {
    if (item?.type !== 'board' || typeof item.id !== 'string') return;
    const list = placements.get(item.id) || [];
    list.push({ boardId: item.id, parentBoardId, containerItemId, item });
    placements.set(item.id, list);
  };
  for (const [parentBoardId, items] of itemsByBoard) {
    if (!Array.isArray(items)) fail('A source board has invalid item data.');
    for (const item of items) {
      add(item, parentBoardId);
      if (item?.type === 'column') {
        if (item.data?.cards !== undefined && !Array.isArray(item.data.cards)) fail('A source column has invalid card data.');
        for (const card of item.data?.cards || []) add(card, parentBoardId, item.id);
      }
    }
  }
  return placements;
};

const countEntities = (entity: any, seen: any) => {
  if (!isObject(entity) || seen.has(entity)) return 0;
  seen.add(entity);
  let total = typeof entity.id === 'string' ? 1 : 0;
  const data = isObject(entity.data) ? entity.data : null;
  for (const list of [data?.cards, data?.tasks, data?.attachedComments, entity.cards, entity.tasks]) {
    if (list === undefined) continue;
    if (!Array.isArray(list)) fail('The source subtree contains an invalid nested item list.', 400);
    for (const child of list) total += countEntities(child, seen);
  }
  return total;
};

/**
 * Read and validate the live board-card subtree for one or more root board IDs.
 * All IDs in `rootBoardIds`, `boards`, and `itemsByBoard` are canonical.
 * `readAccess(boardId)` must return current
 * access metadata or null. Source item arrays are read-only input.
 *
*/
export const inspectBoardSubtrees = ({ rootBoardIds, boards, itemsByBoard, readAccess }: any): {roots: Array<{boardId:string,parentBoardId:string,containerItemId:string|null,boardIds:string[],counts:{boards:number,items:number,dataBytes:number,maxDepth:number}}>, boardIds:string[], sourceRevisions:Map<string,number>, counts:{boards:number,items:number,dataBytes:number,maxDepth:number}} => {
  if (!Array.isArray(rootBoardIds) || !rootBoardIds.length || !(boards instanceof Map)
      || !(itemsByBoard instanceof Map) || typeof readAccess !== 'function') {
    fail('The source subtree request is invalid.', 400);
  }
  if (new Set<any>(rootBoardIds).size !== rootBoardIds.length) fail('The selected board roots overlap.', 400);

  const placements = findBoardPlacements(itemsByBoard);
  const roots = rootBoardIds.map((boardId: any) => {
    const board = boards.get(boardId);
    const found = placements.get(boardId) || [];
    if (!board || board.kind !== 'board' || found.length !== 1 || board.parentBoardId !== found[0].parentBoardId) {
      fail('A selected board is not placed in a live board.', 409);
    }
    return {
      boardId,
      parentBoardId: found[0].parentBoardId,
      containerItemId: found[0].containerItemId
    };
  });
  const sourceRevisions = new Map<any, any>();
  const boardIds: any[] = [];
  const visited = new Set<any>();
  const active = new Set<any>();
  const entitySeen = new WeakSet();
  const counts = { boards: 0, items: 0, dataBytes: 0, maxDepth: 0 };
  let rootMaxDepth = 0;

  const checkReadable = (board: any, { source = true }: any = {}) => {
    if (!board || (source && board.kind !== 'board') || board.trashed_at) fail('A source board is not available for copying.', 403);
    const access = readAccess(board.id);
    if (!access || access.readOnly || access.trashed) fail('A source board is not available for copying.', 403);
    addBoardRevision(sourceRevisions, board);
  };

  const countSubtreeItem = (item: any) => {
    if (!isObject(item) || typeof item.id !== 'string' || !isObject(item.data)) fail('A source board contains an invalid item.', 400);
    const itemError = validateItemData(item);
    if (itemError) fail(`A source board contains invalid item data: ${itemError}`, 400);
    counts.items += countEntities(item, entitySeen);
    counts.dataBytes += bytes(item.data)!;
    if (counts.items > MAX_CLONE_SUBTREE_ITEMS) fail(`A copied subtree may contain at most ${MAX_CLONE_SUBTREE_ITEMS} items.`, 413);
    if (counts.dataBytes > MAX_CLONE_SUBTREE_DATA_BYTES) fail(`A copied subtree may contain at most ${MAX_CLONE_SUBTREE_DATA_BYTES} bytes of item data.`, 413);
  };

  const visit = (boardId: any, depth: any) => {
    if (depth > MAX_CLONE_SUBTREE_DEPTH) fail(`A copied subtree may be at most ${MAX_CLONE_SUBTREE_DEPTH} boards deep.`, 413);
    if (active.has(boardId)) fail('The source subtree contains a board cycle.');
    if (visited.has(boardId)) fail('Selected board roots overlap or a board has duplicate placements.', 400);
    const board = boards.get(boardId);
    if (!board || board.kind !== 'board') fail('A child board is missing from the source subtree.');
    checkReadable(board);
    const rows = itemsByBoard.get(boardId);
    if (!Array.isArray(rows)) fail('A child board is missing from the source subtree.');
    visited.add(boardId);
    active.add(boardId);
    boardIds.push(boardId);
    rootMaxDepth = Math.max(rootMaxDepth, depth);
    counts.boards += 1;
    counts.maxDepth = Math.max(counts.maxDepth, depth);
    if (counts.boards > MAX_CLONE_SUBTREE_BOARDS) fail(`A copied subtree may contain at most ${MAX_CLONE_SUBTREE_BOARDS} boards.`, 413);
    for (const item of rows) {
      countSubtreeItem(item);
      const children = [item, ...cardsOf(item)].filter(candidate => candidate?.type === 'board');
      for (const child of children) {
        const childBoard = boards.get(child.id);
        const childPlacements = placements.get(child.id) || [];
        if (!childBoard || childBoard.parentBoardId !== boardId || childPlacements.length !== 1) {
          fail('A child board has a missing or duplicate live placement.');
        }
        visit(child.id, depth + 1);
      }
    }
    active.delete(boardId);
  };

  for (const root of roots) {
    const parent = boards.get(root.parentBoardId);
    if (!parent) fail('The source placement board is missing.');
    // The caller already has the selected root-card payload. Do not require
    // access to, or disclose a revision for, its containing board.
    const boardStart = boardIds.length;
    const countsBefore = { ...counts };
    rootMaxDepth = 0;
    visit(root.boardId, 1);
    root.boardIds = boardIds.slice(boardStart);
    root.counts = {
      boards: counts.boards - countsBefore.boards,
      items: counts.items - countsBefore.items,
      dataBytes: counts.dataBytes - countsBefore.dataBytes,
      maxDepth: rootMaxDepth
    };
  }
  return { roots, boardIds, sourceRevisions, counts };
};

const visitEntities = (entity: any, callback: any, seen = new WeakSet()) => {
  if (!isObject(entity) || seen.has(entity)) return;
  seen.add(entity);
  callback(entity);
  for (const list of [entity.data?.cards, entity.data?.tasks, entity.data?.attachedComments, entity.cards, entity.tasks]) {
    if (!Array.isArray(list)) continue;
    for (const child of list) visitEntities(child, callback, seen);
  }
};

const collectExistingIds = (boards: any, itemsByBoard: any) => {
  const ids = new Set<any>(boards.keys());
  for (const rows of itemsByBoard.values()) for (const row of rows || []) {
    visitEntities(row, (entity: any) => { if (typeof entity.id === 'string') ids.add(entity.id); });
  }
  return ids;
};

function remapClonedDataReferences(type: any, source: any, data: any, itemIds: any, boardIds: any) {
  if (type === 'comment' && Array.isArray(data?.messages)) {
    data.messages = stripCommentMessageReactions(data.messages);
  }
  if (type === 'shortcut' && typeof source.targetBoardId === 'string') {
    data.targetBoardId = boardIds.get(source.targetBoardId) || source.targetBoardId;
  }
  if (type === 'arrow') {
    for (const field of ['startId', 'endId']) {
      if (typeof source[field] === 'string') data[field] = itemIds.get(source[field]) || source[field];
    }
  }
}

function copyClonedTaskAssignees(entity: any, result: any, sourceBoardId: any, filterTaskAssignees: any) {
  for (let index = 0; index < result.data.tasks.length; index += 1) {
    const task = result.data.tasks[index];
    if (!task || typeof task !== 'object') continue;
    delete task.assigneeIds;
    const sourceAssignees = entity.data.tasks[index]?.assigneeIds;
    const retainedAssignees = filterTaskAssignees?.(sourceAssignees, sourceBoardId);
    if (Array.isArray(retainedAssignees) && retainedAssignees.length) task.assigneeIds = retainedAssignees;
  }
}

function copyClonedTodoFields(entity: any, result: any, sourceBoardId: any, filterTaskAssignees: any) {
  if (entity.type !== 'todo' || !Array.isArray(entity.data?.tasks) || !Array.isArray(result.data?.tasks)) return;
  copyClonedTaskAssignees(entity, result, sourceBoardId, filterTaskAssignees);
  if (Array.isArray(result.data?.attachedComments)) {
    const taskIds = new Map<any, any>(entity.data.tasks.map((task: any, index: any) => [task.id, result.data.tasks[index]?.id]));
    result.data.attachedComments = result.data.attachedComments.map((thread: any) => thread.taskId
      ? { ...thread, taskId: taskIds.get(thread.taskId) || thread.taskId } : thread);
  }
}

function cleanClonedEntityData(entity: any, result: any, entityIds: WeakMap<object, any>, now: number) {
  if (entityIds.has(entity) && ['note', 'document'].includes(entity.type) && isObject(result.data)) {
    delete result.data.syncDuplicatePrompt;
  }
  if (entityIds.has(entity) && isObject(result.data)) delete result.data.reactions;
  if (entityIds.has(entity) && isObject(result.data) && Object.prototype.hasOwnProperty.call(result.data, 'createdAt')) {
    result.data.createdAt = now;
  }
}

function cloneEntityArray(entity: any[], entityIds: any, itemIds: any, boardIds: any, now: any, sourceBoardId: any, filterTaskAssignees: any, seen: WeakMap<object, any>) {
  if (seen.has(entity)) return seen.get(entity);
  const result: any[] = [];
  seen.set(entity, result);
  for (const value of entity) result.push(cloneEntity(value, entityIds, itemIds, boardIds, now, sourceBoardId, filterTaskAssignees, seen));
  return result;
}

function isClonedCardReference(key: string, entity: any, value: any) {
  return key === 'cardId' && entity.type && typeof value === 'string';
}

const cloneEntity = (entity: any, entityIds: any, itemIds: any, boardIds: any, now: any, sourceBoardId: any, filterTaskAssignees: any, seen = new WeakMap()) => {
  if (Array.isArray(entity)) return cloneEntityArray(entity, entityIds, itemIds, boardIds, now, sourceBoardId, filterTaskAssignees, seen);
  if (!isObject(entity)) return entity;
  if (seen.has(entity)) return seen.get(entity);
  const result: any = {};
  seen.set(entity, result);
  for (const [key, value] of Object.entries<any>(entity)) {
    if (key === 'id' && entityIds.has(entity)) result[key] = entityIds.get(entity);
    else if (isClonedCardReference(key, entity, value)) result[key] = itemIds.get(value) || value;
    else {
      const isItemData = key === 'data' && isObject(value);
      result[key] = cloneEntity(value, entityIds, itemIds, boardIds, now, sourceBoardId, filterTaskAssignees, seen);
      if (isItemData) remapClonedDataReferences(entity.type, value, result[key], itemIds, boardIds);
    }
  }
  cleanClonedEntityData(entity, result, entityIds, now);
  copyClonedTodoFields(entity, result, sourceBoardId, filterTaskAssignees);
  if (entityIds.has(entity) && Object.prototype.hasOwnProperty.call(result, 'createdAt')) result.createdAt = now;
  return result;
};

function allocateClonedItemIds(boardIds: any, itemsByBoard: Map<any, any>, sourceToNewBoards: Map<any, any>, allocateId: () => string) {
  const sourceToNewItems = new Map<any, any>();
  const entityIds = new WeakMap();
  for (const sourceBoardId of boardIds) {
    for (const item of itemsByBoard.get(sourceBoardId) || []) {
      visitEntities(item, (entity: any) => {
        if (typeof entity.id !== 'string') return;
        if (entity.type === 'board') {
          if (!sourceToNewBoards.has(entity.id)) fail('A source board reference is outside the inspected subtree.');
          sourceToNewItems.set(entity.id, sourceToNewBoards.get(entity.id));
          entityIds.set(entity, sourceToNewBoards.get(entity.id));
          return;
        }
        const id = allocateId();
        entityIds.set(entity, id);
        if (entity.type) {
          if (sourceToNewItems.has(entity.id)) fail('The source subtree contains a duplicate item ID.');
          sourceToNewItems.set(entity.id, id);
        }
      });
    }
  }
  return { sourceToNewItems, entityIds };
}

function allocateClonedBoardIds(traversal: any, rootMapping: Map<any, any>, boards: Map<any, any>, itemsByBoard: Map<any, any>, allowExistingRootIds: Set<any>, freshId: () => string) {
  const existingIds = collectExistingIds(boards, itemsByBoard);
  const usedIds = new Set<any>(existingIds);
  const sourceToNewBoards = new Map<any, any>();
  for (const root of traversal.roots) {
    const id = rootMapping.get(root.boardId);
    const allowExisting = allowExistingRootIds.has(id) && boards.has(id) && itemsByBoard.has(id);
    if (typeof id !== 'string' || !idPattern.test(id) || (usedIds.has(id) && !allowExisting)) {
      fail('A new board ID is invalid or already in use.', 409);
    }
    sourceToNewBoards.set(root.boardId, id);
    usedIds.add(id);
  }
  const allocateId = () => {
    const id = freshId();
    if (typeof id !== 'string' || !idPattern.test(id) || usedIds.has(id)) fail('A generated clone ID is invalid or already in use.', 409);
    usedIds.add(id);
    return id;
  };
  for (const sourceBoardId of traversal.boardIds) if (!sourceToNewBoards.has(sourceBoardId)) {
    sourceToNewBoards.set(sourceBoardId, allocateId());
  }
  return { sourceToNewBoards, allocateId };
}

function validateCloneSubtreeRequest(traversal: any, rootMapping: any, boards: any, itemsByBoard: any, fallbackBoardMapping: any, allowExistingRootIds: any, freshId: any) {
  if (!traversal || !Array.isArray(traversal.roots) || !(rootMapping instanceof Map)
      || !(boards instanceof Map) || !(itemsByBoard instanceof Map) || !(fallbackBoardMapping instanceof Map)
      || !(allowExistingRootIds instanceof Set) || typeof freshId !== 'function') {
    fail('The clone request is invalid.', 400);
  }
}

/**
 * Clone a previously inspected subtree. Pass the pre-mutation owner graph so
 * generated IDs are checked before root placements are inserted. Root board
 * IDs are supplied by the caller; all other IDs come from `freshId`.
 * Returned item arrays are independent copies. The caller supplies and places
 * each root board card from its selected-item snapshot.
 * `filterTaskAssignees` can retain only source assignees authorized for the
 * destination board that will contain each cloned subtree. It receives the
 * source task assignee IDs and source board ID, and returns retained IDs.
 * `trustedItemSnapshots` contains exact clone content for unchanged shortcut
 * access checks; callers must compare it with final content before using it.
 */
export const cloneBoardSubtrees = ({ traversal, rootMapping, boards, itemsByBoard, freshId, filterTaskAssignees,
  fallbackBoardMapping = new Map<any, any>(), allowExistingRootIds = new Set<any>(), now = Date.now() }: any) => {
  validateCloneSubtreeRequest(traversal, rootMapping, boards, itemsByBoard, fallbackBoardMapping, allowExistingRootIds, freshId);
  const { sourceToNewBoards, allocateId } = allocateClonedBoardIds(traversal, rootMapping, boards, itemsByBoard, allowExistingRootIds, freshId);
  const shortcutBoardMapping = new Map<any, any>(fallbackBoardMapping);
  for (const [sourceBoardId, newBoardId] of sourceToNewBoards) shortcutBoardMapping.set(sourceBoardId, newBoardId);

  const { sourceToNewItems, entityIds } = allocateClonedItemIds(traversal.boardIds, itemsByBoard, sourceToNewBoards, allocateId);
  const clonedBoards = new Map<any, any>();
  const clonedItems = new Map<any, any>();
  const createdBoardIds = new Set<any>();
  const trustedItemSnapshots = new Map<any, any>();
  for (const sourceBoardId of traversal.boardIds) {
    const source = boards.get(sourceBoardId);
    const newBoardId = sourceToNewBoards.get(sourceBoardId);
    const root = traversal.roots.some((entry: any) => entry.boardId === sourceBoardId);
    const parentBoardId = root ? null : sourceToNewBoards.get(source.parentBoardId);
    if (!root && !parentBoardId) fail('A cloned child board has no cloned parent.');
    clonedBoards.set(newBoardId, {
      id: newBoardId,
      kind: 'board',
      title: source.title,
      background_json: source.background_json ?? null,
      default_color_palette_json: serializeBoardColorPalette(getEffectiveBoardColorPalette(
        source.default_color_palette_json, source.created_at)),
      parentBoardId,
      revision: 0,
      trashed_at: null
    });
    createdBoardIds.add(newBoardId);
    const copiedRows: any[] = [];
    for (const item of itemsByBoard.get(sourceBoardId) || []) {
      const copy = cloneEntity(item, entityIds, sourceToNewItems, shortcutBoardMapping, now, sourceBoardId, filterTaskAssignees);
      const content = { id: copy.id, type: copy.type, x: copy.x, y: copy.y, section: itemSection(copy), data: copy.data };
      copiedRows.push(content);
      visitEntities(copy, (entity: any) => {
        if (typeof entity.id === 'string' && entity.type) {
          trustedItemSnapshots.set(entity.id, structuredClone({
            id: entity.id, type: entity.type, x: entity.x, y: entity.y,
            ...(entity === copy ? { section: itemSection(entity) } : {}), data: entity.data
          }));
        }
      });
    }
    clonedItems.set(newBoardId, copiedRows);
  }

  return { boards: clonedBoards, items: clonedItems, sourceToNewBoards, sourceToNewItems, createdBoardIds, trustedItemSnapshots };
};
