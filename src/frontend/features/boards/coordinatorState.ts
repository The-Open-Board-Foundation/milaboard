import { itemSection } from '../../../shared/domain/itemSections';

const clone = (value: any) => structuredClone(value);
export function deepEqual(a: any, b: any): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object'
      || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length
    && keys.every(key => Object.hasOwn(b, key) && deepEqual(a[key], b[key]));
}

const equal = deepEqual;
const content = ({ id, type, x, y, data, section }: any) => ({ id, type, x, y, section: itemSection({ section }), data });
const revision = (item: any) => item.revision;

// Apply only the fields changed after a request was sent. Server fields that
// the user did not change remain intact. Arrays (including cards) are atomic.
export function overlay(base: any, desired: any, confirmed: any) {
  if (equal(base, desired)) return clone(confirmed);
  if (!base || !desired || !confirmed || Array.isArray(desired)
      || typeof desired !== 'object' || typeof confirmed !== 'object') return clone(desired);
  const result = { ...confirmed };
  for (const key of new Set<any>([...Object.keys(base), ...Object.keys(desired)])) {
    if (key === 'revision' || equal(base[key], desired[key])) continue;
    if (!(key in desired)) delete result[key];
    else result[key] = overlay(base[key], desired[key], confirmed[key]);
  }
  return result;
}

export function rebaseItems(captured: any, desired: any, confirmed: any) {
  const old = new Map<any, any>(captured.map((item: any) => [item.id, item]));
  const local = new Map<any, any>(desired.map((item: any) => [item.id, item]));
  const result = new Map<any, any>(confirmed.map((item: any) => [item.id, clone(item)]));
  for (const [id, previous] of old) {
    if (!local.has(id)) result.delete(id);
    else if (!equal(content(previous), content(local.get(id)))) {
      if (!result.has(id)) throw new Error('An edited item was deleted. Download your unsaved work.');
      result.set(id, overlay(previous, local.get(id), result.get(id)));
    }
  }
  for (const [id, item] of local) if (!old.has(id)) result.set(id, clone(item));
  const oldOrder = captured.map((item: any) => item.id).filter((id: any) => local.has(id));
  const newOrder = desired.map((item: any) => item.id).filter((id: any) => old.has(id));
  const order = equal(oldOrder, newOrder) ? confirmed.map((item: any) => item.id) : desired.map((item: any) => item.id);
  return [...new Set<any>([...order, ...desired.map((item: any) => item.id), ...result.keys()])]
    .filter(id => result.has(id)).map(id => result.get(id));
}

export function diffBoard(boardId: any, board: any, sharedChangesByGroup = new Map<any, any>()) {
  const old = new Map<any, any>(board.baseline.map((item: any) => [item.id, item]));
  const next = new Map<any, any>(board.desired.map((item: any) => [item.id, item]));
  const operations: any[] = [];
  board.desired.forEach((item: any, position: any) => {
    const previous = old.get(item.id);
    if (!previous) {
      operations.push({ type: 'item.create', boardId, itemId: item.id, item: {
        ...content(item), data: stripSyncedItemData(item.data)
      }, position });
      return;
    }
    const changes: Record<string, any> = {};
    for (const key of ['type', 'x', 'y', 'section', 'data']) {
      const previousValue = key === 'section' ? itemSection(previous) : previous[key];
      const nextValue = key === 'section' ? itemSection(item) : item[key];
      if (!equal(previousValue, nextValue)) {
        if (key === 'type' && ['note', 'document'].includes(previous.type) && ['note', 'document'].includes(item.type)) continue;
        if (key !== 'data' || !hasSyncedNote(previous)) changes[key] = key === 'data'
          ? stripSyncedItemData(projectSyncedData(item, sharedChangesByGroup)) : clone(nextValue);
        else if (!equal(localNoteData(previous.data, previous.type), localNoteData(item.data, item.type))) {
          changes.data = stripSyncedItemData(projectSyncedData(item, sharedChangesByGroup));
        }
      }
    }
    if (Object.keys(changes).length) operations.push({
      type: 'item.patch', boardId, itemId: item.id, changes, expectedItemRevision: revision(previous)
    });
  });
  for (const item of board.baseline) if (!next.has(item.id)) operations.push({
    type: 'item.delete', boardId, itemId: item.id, expectedItemRevision: revision(item)
  });
  if (!equal(board.baseline.map((item: any) => item.id), board.desired.map((item: any) => item.id))) operations.push({
    type: 'item.reorder', boardId, itemIds: board.desired.map((item: any) => item.id), expectedBoardRevision: board.revision
  });
  return operations;
}

const NOTE_TYPES = new Set<any>(['note', 'document']);
const SHARED_NOTE_FIELDS = ['content', 'color', 'backgroundColor'];
const hasSyncedNote = (item: any) => NOTE_TYPES.has(item?.type) && typeof item.data?.syncedNote?.groupId === 'string'
  && Number.isSafeInteger(item.data.syncedNote.revision) && item.data.syncedNote.revision > 0;

function stripSyncedItemData(data: any) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return clone(data);
  const copy = clone(data);
  delete copy.syncedNote;
  if (Array.isArray(copy.cards)) copy.cards = copy.cards.map(stripSyncedItem);
  return copy;
}

function stripSyncedItem(item: any) {
  if (!item || typeof item !== 'object') return item;
  const copy = clone(item);
  if (NOTE_TYPES.has(copy.type) && copy.data) delete copy.data.syncedNote;
  if (Array.isArray(copy.data?.cards)) copy.data.cards = copy.data.cards.map(stripSyncedItem);
  return copy;
}

function localNoteData(data: any, type: any) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return data;
  const copy = { ...data };
  delete copy.syncedNote;
  for (const field of SHARED_NOTE_FIELDS) delete copy[field];
  if (type === 'document') delete copy.title;
  return copy;
}

export function notePlacements(items: any, containerId: any = null, parentRevision: any = null, result: any[] = []) {
  for (const item of items || []) {
    if (NOTE_TYPES.has(item?.type)) result.push({ item, containerId, parentRevision });
    if (item?.type === 'column') notePlacements(item.data?.cards, item.id, revision(item), result);
  }
  return result;
}

function nextSharedFieldValue(previous: any, desired: any, field: string) {
  const removed = !Object.hasOwn(desired.item.data || {}, field) && Object.hasOwn(previous.item.data || {}, field);
  if (field === 'color' && removed) return null;
  if (field === 'backgroundColor' && removed) {
    throw new Error('The background color of a synced note cannot be cleared this way.');
  }
  return desired.item.data?.[field];
}

function collectSharedFieldChanges(previous: any, desired: any, group: any) {
  const changedFields: Record<string, any> = {};
  const sharedFields = previous.item.type === 'document' ? [...SHARED_NOTE_FIELDS, 'title'] : SHARED_NOTE_FIELDS;
  for (const field of sharedFields) {
    const oldValue = previous.item.data?.[field];
    const nextValue = nextSharedFieldValue(previous, desired, field);
    if (equal(oldValue, nextValue)) continue;
    changedFields[field] = clone(nextValue);
    if (Object.hasOwn(group.changes, field) && !equal(group.changes[field], nextValue)) {
      throw new Error('Two copies of the same synced note have different edits. Retry with one copy selected.');
    }
    group.changes[field] = clone(nextValue);
  }
  return changedFields;
}

export function collectSyncedNoteChanges(changed: any) {
  const groups = new Map<any, any>();
  for (const [boardId, board] of changed) {
    const syncedNotes = notePlacements(board.baseline).filter(placement => hasSyncedNote(placement.item));
    if (!syncedNotes.length) continue;
    const desiredNotes = new Map<any, any>(notePlacements(board.desired).map(placement => [placement.item.id, placement]));
    for (const previous of syncedNotes) {
      const desired = desiredNotes.get(previous.item.id);
      if (!desired) continue;
      const groupId = previous.item.data.syncedNote.groupId;
      let group = groups.get(groupId);
      if (!group) {
        group = {
          boardId, source: previous, expectedGroupRevision: previous.item.data.syncedNote.revision,
          changes: Object.create(null), placements: []
        };
        groups.set(groupId, group);
      } else if (group.expectedGroupRevision !== previous.item.data.syncedNote.revision) {
        throw new Error('Synced copies have different group revisions. Reload the board and retry.');
      }
      const changedFields = collectSharedFieldChanges(previous, desired, group);
      if (Object.keys(changedFields).length) group.placements.push({ boardId, placement: previous, changes: changedFields });
    }
  }
  return [...groups].filter(([, group]) => Object.keys(group.changes).length > 0)
    .map(([groupId, group]) => ({ groupId, ...group }));
}

function projectSyncedData(item: any, sharedChangesByGroup: any) {
  const copy = clone(item.data || {});
  if (NOTE_TYPES.has(item.type)) {
    const shared = sharedChangesByGroup.get(item.data?.syncedNote?.groupId);
    if (shared) Object.assign(copy, clone(shared));
  }
  if (item.type === 'column' && Array.isArray(copy.cards)) {
    copy.cards = copy.cards.map((card: any) => {
      const projected = clone(card);
      const shared = sharedChangesByGroup.get(card.data?.syncedNote?.groupId);
      if (shared) projected.data = { ...projected.data, ...clone(shared) };
      return projected;
    });
  }
  return copy;
}

