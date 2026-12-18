import { deepEqual } from '../coordinatorState';
import { itemSection } from '../../../../shared/domain/itemSections';
import { collectBoardCardIds, isValidBoardCloneSource, sameBoardCloneSource } from '../cloneIntents';
import { collectNonemptyCommentIds, isValidCommentCloneSource, sameCommentCloneSource } from '../../../../cards/comment/commentCloneIntents';
import { collectMentionCloneIds, isValidMentionCloneSource, sameMentionCloneSource } from '../mentionCloneIntents';
import { collectLabelCloneTargetIds, isValidLabelCloneSourceForDestination, sameLabelCloneSource } from '../../labels/labelCloneIntents';
import { collectTodoTaskIds, isValidTaskAssignmentCloneSource, sameTaskAssignmentCloneSource } from '../taskAssignmentCloneIntents';
import { isValidTodoSharedCloneSource, sameTodoSharedCloneSource } from '../todoSharedCloneIntents';

export const clone = (value: any) => structuredClone(value);
export const equal = deepEqual;
export const sameItem = (a: any, b: any) => a === b || (a.id === b.id && a.type === b.type
  && equal(a.x, b.x) && equal(a.y, b.y) && itemSection(a) === itemSection(b) && equal(a.data, b.data));
export const sameItems = (a: any, b: any) => a === b || (a.length === b.length
  && a.every((item: any, index: number) => sameItem(item, b[index])));
export const revision = (item: any) => item.revision;
export const startupHistoryResetActors = new Set<any>();
export const NOTE_TYPES = new Set<any>(['note', 'document']);

export function findNotePlacement(items: any, itemId: any) {
  for (const item of items || []) {
    if (item?.id === itemId && NOTE_TYPES.has(item.type)) return { item, containerId: null };
    if (item?.type !== 'column') continue;
    const card = (item.data?.cards || []).find((candidate: any) => candidate?.id === itemId && NOTE_TYPES.has(candidate.type));
    if (card) return { item: card, containerId: item.id };
  }
  return null;
}

export function pruneSyncedNoteCopies(value: any, desired: any, baseline: any) {
  const next = Object.create(null);
  for (const [itemId, intent] of Object.entries<any>(value || {})) {
    const source = findNotePlacement(desired, intent?.source?.itemId);
    if (findNotePlacement(desired, itemId) && !findNotePlacement(baseline, itemId)
        && source && source.containerId === (intent.source.containerId || null)) next[itemId] = intent;
  }
  return next;
}

export const CLONE_SOURCE_KINDS = [
  { field: 'cloneSources', collect: collectBoardCardIds, isValid: isValidBoardCloneSource, same: sameBoardCloneSource, subject: 'A copied board has invalid source information.' },
  { field: 'commentCloneSources', collect: collectNonemptyCommentIds, isValid: isValidCommentCloneSource, same: sameCommentCloneSource, subject: 'A copied comment has invalid source information.' },
  { field: 'mentionCloneSources', collect: collectMentionCloneIds, isValid: isValidMentionCloneSource, same: sameMentionCloneSource, subject: 'A copied mention has invalid source information.' },
  { field: 'labelCloneSources', collect: collectLabelCloneTargetIds, isValid: isValidLabelCloneSourceForDestination, same: sameLabelCloneSource, subject: 'A copied item has invalid label source information.' },
  { field: 'taskAssignmentCloneSources', collect: collectTodoTaskIds, isValid: isValidTaskAssignmentCloneSource, same: sameTaskAssignmentCloneSource, subject: 'A copied task has invalid assignment source information.' },
  { field: 'todoSharedCloneSources', collect: collectTodoTaskIds, isValid: isValidTodoSharedCloneSource, same: sameTodoSharedCloneSource, subject: 'A copied To-do has invalid source information.' }
];
// These kinds track one id per entry. Task-based kinds need per-task checks.
export const ID_CLONE_SOURCE_KINDS = CLONE_SOURCE_KINDS.filter(kind => kind.collect !== collectTodoTaskIds);
export const notePlacementRef = (boardId: any, itemId: any, containerId: any) => ({
  boardId,
  itemId,
  ...(containerId ? { containerId } : {})
});
export const expectedGroupRevisionField = (value: any) => (Number.isSafeInteger(value) ? { expectedGroupRevision: value } : {});
export const currentViewCheck = (isCurrent: any) => () => {
  try { return typeof isCurrent === 'function' && isCurrent() === true; }
  catch { return false; }
};
export const singleBoardBody = (board: any, mutationId: any, operations: any) => ({
  mutationId,
  baseRevision: board.revision,
  boardRevisions: { [board.stableId]: board.revision },
  operations
});
export const firstById = (items: any) => {
  const byId = new Map<any, any>();
  for (const item of items) if (!byId.has(item?.id)) byId.set(item?.id, item);
  return byId;
};
export const SAFE_ENTITY_ID = /^[0-9A-Za-z_-]{1,128}$/;
export const ensureBoardSourceMaps = (board: any) => {
  board.commentCloneSources ||= Object.create(null);
  board.labelCloneSources ||= Object.create(null);
  board.mentionCloneSources ||= Object.create(null);
  board.taskAssignmentCloneSources ||= Object.create(null);
  board.todoSharedCloneSources ||= Object.create(null);
  board.syncedNoteCopies ||= Object.create(null);
};
export const restoredCoordinatorState = (saved: any) => ({
  protocolBlocked: Boolean(saved?.protocolBlocked),
  boards: saved?.boards || [],
  flight: saved?.flight || null,
  past: saved?.past || [],
  future: saved?.future || []
});
export const initialCoordinatorStatus = (parsedSaved: any, saved: any, protocolBlocked: boolean) => ({
  status: parsedSaved.error || saved?.status === 'conflict' || protocolBlocked ? 'conflict' : 'saved',
  error: parsedSaved.error || saved?.error || (protocolBlocked ? 'The app and server versions do not match. Your edits are still in this tab.' : '')
});
