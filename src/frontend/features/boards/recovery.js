import {
  collectBoardCardIds, isValidBoardCloneSources, isValidBoardCloneSource, isValidCloneEntityId, sameBoardCloneSource
} from './cloneIntents.js';
import { hasValidItemSection, itemSection } from '../../../shared/domain/itemSections.js';
import { isItemTranslateOperation, translateItemPosition } from '../../../shared/domain/itemTranslation.js';
import { validateTodoTasks } from '../../../shared/domain/todoContent.js';
import { validateCommentMessages } from '../../../shared/domain/commentContent.js';
import { validateCommentOperation } from '../../../shared/domain/commentOperations.js';
import { validateCommentCloneOperation } from '../../../shared/domain/commentClone.js';
import { validateLabelCloneOperation } from '../../../shared/domain/labelClone.js';
import { validateTrashRestoreOperation } from '../../../shared/domain/trashRestore.js';
import { COLUMN_CONVERSION_OPERATION, validateColumnConversion } from '../../../shared/domain/columnConversion.js';
import { validateTableContent } from '../../../shared/domain/tableContent.js';
import { collectNonemptyCommentIds, isValidCommentCloneSources, isValidCommentCloneSource, sameCommentCloneSource } from '../comments/commentCloneIntents.js';
import { collectLabeledLinkIds, isValidLabelCloneSources, isValidLabelCloneSource, sameLabelCloneSource } from '../labels/labelCloneIntents.js';
import { BOARD_ITEM_TYPE_SET, canBeColumnCard, supportsAttachedComments } from '../../../shared/domain/itemTypes.js';
import { BOARD_OPERATION_PROTOCOL_VERSION } from '../../../shared/config/boardProtocol.js';
import { MAX_BOARD_ITEMS, MAX_CLONE_SUBTREE_ITEMS, MAX_ITEM_DATA_BYTES, MAX_OPERATIONS } from '../../../shared/domain/limits.js';
import { isValidMutationUndoGroup } from '../../../shared/domain/undoGroup.js';
import { isItemAccentColor, isNoteBackgroundColor } from '../../../shared/domain/itemColor.js';
import { validateNoteContent } from '../../../shared/domain/noteContent.js';
import { walkBoardItemTree } from '../../../shared/domain/boardItems.js';

export const RECOVERY_VERSION = 4;

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const validId = isValidCloneEntityId;
const validTaskData = (data, { nested = false, type = null } = {}) => {
  if (!isObject(data)) return false;
  const hasTableFields = ['rows', 'columns', 'cells'].some(field => Object.hasOwn(data, field));
  if (type === 'table' || (type === null && hasTableFields)) {
    if (validateTableContent(data)) return false;
  }
  if (type === 'todo') {
    if (!Array.isArray(data.tasks) || validateTodoTasks(data.tasks)) return false;
  } else if (Object.hasOwn(data, 'tasks') && validateTodoTasks(data.tasks)) return false;
  if (type && !supportsAttachedComments(type) && Object.hasOwn(data, 'attachedComments')) return false;
  if ((type === null || supportsAttachedComments(type)) && Object.hasOwn(data, 'attachedComments')) {
    if (!Array.isArray(data.attachedComments) || data.attachedComments.length > MAX_BOARD_ITEMS
        || !data.attachedComments.every(thread => isObject(thread) && validId(thread.id)
          && thread.type === 'comment' && isObject(thread.data) && !Object.hasOwn(thread, 'section')
          && ((thread.x === undefined && thread.y === undefined)
            || (Number.isFinite(thread.x) && Number.isFinite(thread.y)))
          && validTaskData(thread.data, { nested: true, type: 'comment' }))) return false;
  }
  if ((type === 'comment' || (type === null && Object.hasOwn(data, 'messages')))
      && validateCommentMessages(data.messages)) return false;
  if (type && type !== 'todo' && Object.hasOwn(data, 'tasks')) return false;
  if (type && type !== 'column' && Object.hasOwn(data, 'cards')) return false;
  if (!Object.hasOwn(data, 'cards')) return true;
  if (nested || !Array.isArray(data.cards)) return false;
  return data.cards.every(card => isObject(card) && BOARD_ITEM_TYPE_SET.has(card.type)
    && canBeColumnCard(card) && isObject(card.data)
    && !Object.hasOwn(card, 'section') && validTaskData(card.data, { nested: true, type: card.type }));
};
const validItemTaskData = item => isObject(item) && validTaskData(item.data, { type: item.type });
const validItems = value => Array.isArray(value) && value.every(item => isObject(item)
  && typeof item.id === 'string' && typeof item.type === 'string'
  && Number.isFinite(item.x) && Number.isFinite(item.y) && isObject(item.data)
  && hasValidItemSection(item) && validItemTaskData(item))
  && new Set([...walkBoardItemTree(value)].map(entry => entry.item.id)).size
    === [...walkBoardItemTree(value)].length;
const validReferenceAccessProjection = value => hasOnlyKeys(value,
  ['revision', 'shortcutTargets', 'visibleReferenceIds'])
  && Number.isSafeInteger(value.revision) && value.revision >= 0
  && isObject(value.shortcutTargets)
  && Object.keys(value.shortcutTargets).length <= MAX_CLONE_SUBTREE_ITEMS
  && Object.entries(value.shortcutTargets).every(([id, targetId]) => validId(id)
    && (targetId === null || validId(targetId)))
  && Array.isArray(value.visibleReferenceIds)
  && value.visibleReferenceIds.length <= MAX_CLONE_SUBTREE_ITEMS
  && value.visibleReferenceIds.every(validId)
  && new Set(value.visibleReferenceIds).size === value.visibleReferenceIds.length;
const validPayload = value => isObject(value)
  && (value.kind === 'board' || value.kind === 'home')
  && (value.containerMode === undefined || value.containerMode === 'board' || (value.containerMode === 'column' && value.kind === 'board'))
  && (value.childRevisions === undefined || (isObject(value.childRevisions)
    && Object.entries(value.childRevisions).every(([id, revision]) => validId(id)
      && (revision === null || (Number.isSafeInteger(revision) && revision >= 0)))))
  && (value.referenceAccessProjection === undefined || validReferenceAccessProjection(value.referenceAccessProjection))
  && typeof value.boardId === 'string' && value.boardId.length > 0
  && (value.items === undefined || validItems(value.items))
  && (value.revision === undefined || (Number.isSafeInteger(value.revision) && value.revision >= 0))
  && (value.historyFloor === undefined || (Number.isSafeInteger(value.historyFloor) && value.historyFloor >= 0));
const hasOnlyKeys = (value, required, optional = []) => isObject(value)
  && required.every(key => Object.prototype.hasOwnProperty.call(value, key))
  && Object.keys(value).every(key => required.includes(key) || optional.includes(key));
const findNotePlacement = (items, itemId) => {
  for (const item of items || []) {
    if (['note', 'document'].includes(item?.type) && item.id === itemId) return { item, containerId: null };
    if (item?.type !== 'column') continue;
    const card = (item.data?.cards || []).find(candidate => ['note', 'document'].includes(candidate?.type) && candidate.id === itemId);
    if (card) return { item: card, containerId: item.id };
  }
  return null;
};
const validSyncedNoteCopies = (value, board, boardKey) => isObject(value)
  && Object.entries(value).every(([targetId, intent]) => {
    const source = intent?.source;
    const target = findNotePlacement(board.desired, targetId);
    const baselineTarget = findNotePlacement(board.baseline, targetId);
    const sourcePlacement = findNotePlacement(board.desired, source?.itemId);
    return validId(targetId) && targetId !== source?.itemId && !baselineTarget && Boolean(target) && Boolean(sourcePlacement)
      && !target.item.data?.syncedNote
      && hasOnlyKeys(intent, ['source'], ['expectedGroupRevision'])
      && hasOnlyKeys(source, ['boardKey', 'boardId', 'itemId', 'containerId'])
      && source.boardKey === boardKey && source.boardId === board.stableId
      && validId(source.itemId) && (source.containerId === null || validId(source.containerId))
      && sourcePlacement.containerId === source.containerId
      && sourcePlacement.item.type === target.item.type
      && (intent.expectedGroupRevision === undefined
        || (Number.isSafeInteger(intent.expectedGroupRevision) && intent.expectedGroupRevision > 0));
  });
const validBoard = value => hasOnlyKeys(value,
  ['baseline', 'desired', 'revision', 'shared', 'stableId', 'requestId', 'payload', 'cloneSources'],
  ['commentCloneSources', 'labelCloneSources', 'syncedNoteCopies',
   'epoch', 'accessRole', 'remotePayload', 'accessGeneration'])
  && validItems(value.baseline) && validItems(value.desired)
  && Number.isSafeInteger(value.revision) && value.revision >= 0
  && (value.epoch === undefined || value.epoch === null || typeof value.epoch === 'string')
  && typeof value.shared === 'boolean'
  && typeof value.stableId === 'string' && value.stableId.length > 0
  && typeof value.requestId === 'string' && value.requestId.length > 0
  && validPayload(value.payload)
  && (value.remotePayload === undefined || validPayload(value.remotePayload))
  && (value.accessRole === undefined || value.accessRole === null || ['owner', 'editor', 'viewer'].includes(value.accessRole))
  && (value.accessGeneration === undefined || (Number.isSafeInteger(value.accessGeneration) && value.accessGeneration >= 0))
  && (isObject(value.cloneSources) && !Object.keys(value.cloneSources).length
    || (typeof value.payload?.ownerUserId === 'string'
      && isValidBoardCloneSources(value.cloneSources, value.payload.ownerUserId)))
  && (value.commentCloneSources === undefined
    || (isObject(value.commentCloneSources) && (!Object.keys(value.commentCloneSources).length
      || (typeof value.payload?.ownerUserId === 'string'
        && isValidCommentCloneSources(value.commentCloneSources, value.payload.ownerUserId)))))
  && (value.labelCloneSources === undefined
    || (isObject(value.labelCloneSources) && (!Object.keys(value.labelCloneSources).length
      || (typeof value.payload?.ownerUserId === 'string'
        && isValidLabelCloneSources(value.labelCloneSources, value.payload.ownerUserId)))))
  && (value.syncedNoteCopies === undefined
    || validSyncedNoteCopies(value.syncedNoteCopies, value, value.shared ? `shared:${value.stableId}` : value.stableId));
const validSyncedPlacement = value => hasOnlyKeys(value, ['boardId', 'itemId'], ['containerId'])
  && validId(value.boardId) && validId(value.itemId)
  && (value.containerId === undefined || validId(value.containerId));
const validNoteSyncOperation = operation => hasOnlyKeys(operation, ['type', 'source', 'target'], ['expectedGroupRevision'])
  && validSyncedPlacement(operation.source) && validSyncedPlacement(operation.target)
  && (operation.expectedGroupRevision === undefined
    || (Number.isSafeInteger(operation.expectedGroupRevision) && operation.expectedGroupRevision > 0));
const validNoteSharedPatchOperation = operation => hasOnlyKeys(operation,
  ['type', 'boardId', 'id', 'expectedItemRevision', 'expectedGroupRevision', 'changes'], ['containerId'])
  && validId(operation.boardId) && validId(operation.id)
  && (operation.containerId === undefined || validId(operation.containerId))
  && Number.isSafeInteger(operation.expectedItemRevision) && operation.expectedItemRevision >= 0
  && Number.isSafeInteger(operation.expectedGroupRevision) && operation.expectedGroupRevision > 0
  && isObject(operation.changes) && Object.keys(operation.changes).length > 0
  && Object.keys(operation.changes).every(key => ['content', 'color', 'backgroundColor', 'title'].includes(key))
  && (!Object.hasOwn(operation.changes, 'content') || !validateNoteContent(operation.changes.content))
  && (!Object.hasOwn(operation.changes, 'color') || operation.changes.color === null || isItemAccentColor(operation.changes.color))
  && (!Object.hasOwn(operation.changes, 'backgroundColor') || isNoteBackgroundColor(operation.changes.backgroundColor))
  && (!Object.hasOwn(operation.changes, 'title') || (typeof operation.changes.title === 'string'
    && new TextEncoder().encode(operation.changes.title).byteLength <= MAX_ITEM_DATA_BYTES));
const validNoteConversionOperation = operation => hasOnlyKeys(operation,
  ['type', 'boardId', 'id', 'expectedItemRevision', 'targetType'], ['containerId', 'expectedGroupRevision'])
  && operation.type === 'note.convertType' && validId(operation.boardId) && validId(operation.id)
  && (operation.containerId === undefined || validId(operation.containerId))
  && Number.isSafeInteger(operation.expectedItemRevision) && operation.expectedItemRevision >= 0
  && ['note', 'document'].includes(operation.targetType)
  && (operation.expectedGroupRevision === undefined
    || (Number.isSafeInteger(operation.expectedGroupRevision) && operation.expectedGroupRevision > 0));
const validLabelCreateAndAssignOperation = operation => hasOnlyKeys(operation,
  ['type', 'boardId', 'label', 'targets'])
  && operation.type === 'labels.createAndAssign' && validId(operation.boardId)
  && hasOnlyKeys(operation.label, ['name', 'color'])
  && typeof operation.label.name === 'string' && operation.label.name.trim() === operation.label.name
  && operation.label.name.length >= 1 && operation.label.name.length <= 30
  && isItemAccentColor(operation.label.color)
  && Array.isArray(operation.targets) && operation.targets.length > 0
  && operation.targets.length <= MAX_BOARD_ITEMS
  && operation.targets.every(target => hasOnlyKeys(target, ['itemId'], ['containerId'])
    && validId(target.itemId) && (target.containerId === undefined || validId(target.containerId)))
  && new Set(operation.targets.map(target => target.itemId)).size === operation.targets.length;
const validOperation = operation => isObject(operation) && typeof operation.type === 'string'
  && ['expectedItemRevision', 'expectedBoardRevision', 'expectedDestinationRevision'].every(field => (
    operation[field] === undefined || (Number.isSafeInteger(operation[field]) && operation[field] >= 0)
  ))
  && (operation.type !== 'note.sync' || validNoteSyncOperation(operation))
  && (operation.type !== 'note.sharedPatch' || validNoteSharedPatchOperation(operation))
  && (operation.type !== 'note.convertType' || validNoteConversionOperation(operation))
  && (operation.type !== 'labels.createAndAssign' || validLabelCreateAndAssignOperation(operation))
  && (operation.type !== 'boards.clone' || (Array.isArray(operation.sources) && operation.sources.length > 0
    && operation.sources.every(source => isObject(source) && validId(source.sourceBoardId) && validId(source.newBoardId))
    && new Set(operation.sources.map(source => source.newBoardId)).size === operation.sources.length
    && isObject(operation.sourceRevisions) && Object.keys(operation.sourceRevisions).length > 0
    && Object.entries(operation.sourceRevisions).every(([id, revision]) => validId(id) && Number.isSafeInteger(revision) && revision >= 0)
    && operation.sources.every(source => Object.hasOwn(operation.sourceRevisions, source.sourceBoardId))))
  && (operation.type !== 'comments.clone' || !validateCommentCloneOperation(operation))
  && (operation.type !== 'labels.clone' || !validateLabelCloneOperation(operation))
  && (operation.type !== COLUMN_CONVERSION_OPERATION || !validateColumnConversion(operation))
  && (operation.type !== 'item.restoreTo' || !validateTrashRestoreOperation(operation))
  && (operation.type !== 'item.translate' || isItemTranslateOperation(operation))
  && (!operation.type.startsWith('comment.') || (operation.expectedItemRevision !== undefined && !validateCommentOperation(operation)))
  && (!Object.hasOwn(operation, 'item') || validItemTaskData(operation.item))
  && (!isObject(operation.changes) || !Object.hasOwn(operation.changes, 'data')
    || validTaskData(operation.changes.data, { type: operation.changes.type || null }));
const validOperations = value => Array.isArray(value) && value.every(operation => (
  operation?.type === 'mutation.undoGroup' ? isValidMutationUndoGroup(operation) : validOperation(operation)
)) && (!value.some(operation => operation?.type === 'mutation.undoGroup') || value.length === 1);
const validFlightHeader = value => hasOnlyKeys(value,
  ['root', 'kind', 'captured', 'accessGenerations', 'body'],
  ['cloneManifestPending', 'cloneSources', 'commentCloneSources', 'labelCloneSources', 'quickNoteSourceId', 'positionFollowup',
    'deferredPositionFollowup', 'durablePositionOnly'])
  && typeof value.root === 'string' && isObject(value.captured) && Object.hasOwn(value.captured, value.root)
  && Object.values(value.captured).every(validItems)
  && isObject(value.accessGenerations) && Object.values(value.accessGenerations).every(generation => Number.isSafeInteger(generation) && generation >= 0);
const validOperationFlight = value => ['edit', 'undo', 'redo'].includes(value.kind)
  && !Object.hasOwn(value, 'quickNoteSourceId')
  && hasOnlyKeys(value.body, ['mutationId', 'baseRevision', 'boardRevisions', 'operations'])
  && typeof value.body.mutationId === 'string' && value.body.mutationId.length > 0
  && Number.isSafeInteger(value.body.baseRevision) && value.body.baseRevision >= 0
  && isObject(value.body.boardRevisions) && Object.values(value.body.boardRevisions).every(revision => Number.isSafeInteger(revision) && revision >= 0)
  && validOperations(value.body.operations) && value.body.operations.length > 0
  && (!value.body.operations.some(operation => ['note.convertType', 'labels.createAndAssign'].includes(operation.type))
    || (value.kind === 'edit' && value.body.operations.length === 1))
  && (value.durablePositionOnly === undefined || (value.durablePositionOnly === true
    && value.kind === 'edit' && value.body.operations.every(operation => (
      operation.type === 'item.translate' ? isItemTranslateOperation(operation)
        : operation.type === 'item.patch' && validId(operation.itemId)
          && isObject(operation.changes) && Object.keys(operation.changes).length > 0
          && Object.keys(operation.changes).every(key => key === 'x' || key === 'y')
          && Object.values(operation.changes).every(Number.isFinite)
    ))))
  && (value.deferredPositionFollowup === undefined || (value.kind === 'edit'
    && !value.cloneManifestPending && value.cloneSources === undefined && value.commentCloneSources === undefined && value.labelCloneSources === undefined
    && hasOnlyKeys(value.deferredPositionFollowup, ['rootBoardId', 'sourceMutationId', 'sealed', 'positions'])
    && validId(value.deferredPositionFollowup.rootBoardId)
    && typeof value.deferredPositionFollowup.sourceMutationId === 'string'
    && value.deferredPositionFollowup.sourceMutationId === value.body.mutationId
    && typeof value.deferredPositionFollowup.sealed === 'boolean'
    && Array.isArray(value.deferredPositionFollowup.positions)
    && value.deferredPositionFollowup.positions.length > 0
    && value.deferredPositionFollowup.positions.length <= MAX_OPERATIONS
    && value.deferredPositionFollowup.positions.every(position => hasOnlyKeys(position,
      ['id', 'expectedX', 'expectedY', 'x', 'y'])
      && validId(position.id)
      && [position.expectedX, position.expectedY, position.x, position.y].every(Number.isFinite)
      && (position.x !== position.expectedX || position.y !== position.expectedY))
    && new Set(value.deferredPositionFollowup.positions.map(position => position.id)).size
      === value.deferredPositionFollowup.positions.length))
  && (value.positionFollowup === undefined || (value.kind === 'edit'
    && hasOnlyKeys(value.positionFollowup, ['sourceMutationId', 'sourceRootRevision'])
    && typeof value.positionFollowup.sourceMutationId === 'string'
    && value.positionFollowup.sourceMutationId.length > 0 && value.positionFollowup.sourceMutationId.length <= 200
    && /^[\x21-\x7e]+$/.test(value.positionFollowup.sourceMutationId)
    && Number.isSafeInteger(value.positionFollowup.sourceRootRevision)
    && value.positionFollowup.sourceRootRevision >= 0
    && value.body.baseRevision === value.positionFollowup.sourceRootRevision
    && value.body.operations.length > 0
    && Object.keys(value.body.boardRevisions).length === 1
    && value.body.boardRevisions[value.body.operations[0]?.boardId] === value.positionFollowup.sourceRootRevision
    && value.body.operations.every(operation => operation.boardId === value.body.operations[0]?.boardId
      && (operation.type === 'item.patch'
        ? validId(operation.itemId)
          && isObject(operation.changes) && Object.keys(operation.changes).length > 0
          && Object.keys(operation.changes).every(key => key === 'x' || key === 'y')
          && Object.values(operation.changes).every(Number.isFinite)
        : isItemTranslateOperation(operation)))))
  && (!value.body.operations.some(operation => operation.type === 'mutation.undoGroup')
    || value.kind === 'undo' || value.kind === 'redo')
  && (value.cloneManifestPending === undefined || typeof value.cloneManifestPending === 'boolean')
  && (value.cloneSources === undefined || (Array.isArray(value.cloneSources) && value.cloneSources.length > 0
    && value.cloneSources.every(entry => isObject(entry) && Object.keys(entry).length === 3
      && typeof entry.boardKey === 'string' && entry.boardKey.length > 0 && validId(entry.itemId)
      && isValidBoardCloneSource(entry.source))))
  && (value.commentCloneSources === undefined || (Array.isArray(value.commentCloneSources) && value.commentCloneSources.length > 0
    && value.commentCloneSources.every(entry => isObject(entry) && Object.keys(entry).length === 3
      && typeof entry.boardKey === 'string' && entry.boardKey.length > 0 && validId(entry.itemId)
      && isValidCommentCloneSource(entry.source))))
  && (value.labelCloneSources === undefined || (Array.isArray(value.labelCloneSources) && value.labelCloneSources.length > 0
    && value.labelCloneSources.every(entry => isObject(entry) && Object.keys(entry).length === 3
      && typeof entry.boardKey === 'string' && entry.boardKey.length > 0 && validId(entry.itemId)
      && entry.itemId !== entry.source?.itemId
      && isValidLabelCloneSource(entry.source))))
  && (value.cloneManifestPending
    ? ((value.cloneSources?.length > 0 || value.commentCloneSources?.length > 0 || value.labelCloneSources?.length > 0)
      && !value.body.operations.some(operation => ['boards.clone', 'comments.clone', 'labels.clone'].includes(operation.type)))
    : value.cloneSources === undefined && value.commentCloneSources === undefined && value.labelCloneSources === undefined);
const validQuickNoteTransferFlight = value => value.kind === 'quick-note-transfer'
  && hasOnlyKeys(value, ['root', 'kind', 'captured', 'accessGenerations', 'body', 'quickNoteSourceId'])
  && validId(value.quickNoteSourceId)
  && hasOnlyKeys(value.body, ['sourceRevision', 'targetBoardId', 'baseRevision', 'mutationId', 'x', 'y', 'section'])
  && Number.isSafeInteger(value.body.sourceRevision) && value.body.sourceRevision >= 1
  && validId(value.body.targetBoardId)
  && Number.isSafeInteger(value.body.baseRevision) && value.body.baseRevision >= 0
  && typeof value.body.mutationId === 'string' && value.body.mutationId.length > 0
  && Number.isFinite(value.body.x) && Number.isFinite(value.body.y)
  && hasValidItemSection({ id: 'quick-note-transfer', type: 'note', x: value.body.x, y: value.body.y,
    section: value.body.section, data: {} })
  && Object.keys(value.captured).length === 1 && Object.keys(value.accessGenerations).length === 1
  && Object.hasOwn(value.accessGenerations, value.root);
const validFlight = value => value === null || (validFlightHeader(value)
  && (validOperationFlight(value) || validQuickNoteTransferFlight(value)));
const validCompactHistory = value => Array.isArray(value) && value.every(entry => isObject(entry)
  && Object.keys(entry).length >= 4 && Object.keys(entry).length <= 6
  && ['root', 'mutationId', 'boardIds', 'inverseOperations'].every(key => Object.prototype.hasOwnProperty.call(entry, key))
  && Object.keys(entry).every(key => ['root', 'mutationId', 'boardIds', 'inverseOperations', 'boardRevisions', 'positionFollowupRevision'].includes(key))
  && typeof entry.root === 'string'
  && typeof entry.mutationId === 'string' && entry.mutationId.length > 0
  && Array.isArray(entry.boardIds)
  && entry.boardIds.every(id => typeof id === 'string' && id.length > 0)
  && new Set(entry.boardIds).size === entry.boardIds.length
  && (entry.boardRevisions === undefined || isObject(entry.boardRevisions)
    && Object.entries(entry.boardRevisions).every(([id, revision]) => entry.boardIds.includes(id)
      && Number.isSafeInteger(revision) && revision >= 0))
  && (entry.positionFollowupRevision === undefined
    || (Number.isSafeInteger(entry.positionFollowupRevision) && entry.positionFollowupRevision >= 0
      && isObject(entry.boardRevisions) && Object.keys(entry.boardRevisions).length === entry.boardIds.length
      && entry.boardIds.every(id => Object.hasOwn(entry.boardRevisions, id))
      && Array.isArray(entry.inverseOperations) && entry.inverseOperations.length === 1
      && ['mutation.undo', 'mutation.undoGroup'].includes(entry.inverseOperations[0]?.type)
      && !Object.hasOwn(entry.inverseOperations[0], 'quickNoteEffects')
      && (entry.inverseOperations[0]?.type === 'mutation.undo'
        ? entry.inverseOperations[0].targetMutationId === entry.mutationId
        : isValidMutationUndoGroup(entry.inverseOperations[0])
          && entry.inverseOperations[0].targetMutationIds.at(-1) === entry.mutationId)))
  && validOperations(entry.inverseOperations));

/** Keep only the data that a later undo or redo needs from an accepted result. */
export const compactHistory = (root, result) => ({
  root,
  mutationId: result.mutationId,
  boardIds: [...new Set((result.boards || []).map(board => board.boardId))],
  boardRevisions: Object.fromEntries((result.boards || [])
    .filter(board => typeof board?.boardId === 'string' && Number.isSafeInteger(board.revision) && board.revision >= 0)
    .map(board => [board.boardId, board.revision])),
  inverseOperations: structuredClone(result.inverseOperations || [])
});

/** Drop undo/redo entries that predate a board's permanent history floor. */
export const pruneHistoryForFloors = (past, future, floors) => {
  const survives = entry => !entry.boardIds.some(boardId => {
    const floor = floors instanceof Map ? floors.get(boardId) : floors?.[boardId];
    if (!Number.isSafeInteger(floor) || floor <= 0) return false;
    const revision = entry.boardRevisions?.[boardId];
    return !Number.isSafeInteger(revision) || revision < floor;
  });
  const nextPast = past.filter(survives);
  const nextFuture = future.filter(survives);
  return { past: nextPast, future: nextFuture, changed: nextPast.length !== past.length || nextFuture.length !== future.length };
};

/** Parse and validate the whole stored envelope before the caller builds Maps. */
export const parseRecoveryEnvelope = raw => {
  if (raw === null || raw === undefined) return { envelope: null, error: null };
  let value;
  try { value = JSON.parse(raw); } catch { return { envelope: null, error: 'Saved recovery data is not valid JSON.' }; }
  if (!isObject(value)) return { envelope: null, error: 'Saved recovery data has an invalid format.' };
  if (value.version !== RECOVERY_VERSION) return { envelope: null, error: 'Saved recovery data uses an unsupported version.' };
  if (!hasOnlyKeys(value, ['version', 'protocolVersion', 'boards', 'flight', 'status', 'error', 'past', 'future'], ['protocolBlocked'])) {
    return { envelope: null, error: 'Saved recovery data has an invalid format.' };
  }
  if (!Array.isArray(value.boards) || !value.boards.every(entry => Array.isArray(entry) && entry.length === 2
    && typeof entry[0] === 'string' && validBoard(entry[1]))) return { envelope: null, error: 'Saved recovery data has invalid board entries.' };
  if (value.boards.some(([id, board]) => id !== (board.shared ? `shared:${board.stableId}` : board.stableId)
      || board.requestId !== board.stableId || board.payload.boardId !== board.stableId)) {
    return { envelope: null, error: 'Saved recovery data has inconsistent board identities.' };
  }
  if (new Set(value.boards.map(([id]) => id)).size !== value.boards.length) return { envelope: null, error: 'Saved recovery data has duplicate board entries.' };
  const boardIdentities = value.boards.map(([, board]) => `${board.shared ? 'shared' : 'owner'}\u0000${board.stableId}`);
  if (new Set(boardIdentities).size !== boardIdentities.length) return { envelope: null, error: 'Saved recovery data has duplicate board identities.' };
  if (!validFlight(value.flight) || !validCompactHistory(value.past) || !validCompactHistory(value.future)) {
    return { envelope: null, error: 'Saved recovery data has invalid pending changes or history.' };
  }
  const hasBoardKey = id => value.boards.some(([key]) => key === id);
  const savedBoards = new Map(value.boards);
  for (const [boardKey, board] of savedBoards) {
    const desiredComments = collectNonemptyCommentIds(board.desired);
    const baselineComments = collectNonemptyCommentIds(board.baseline);
    for (const [threadId, source] of Object.entries(board.commentCloneSources || {})) {
      if (!desiredComments.has(threadId) || baselineComments.has(threadId)
          || !isValidCommentCloneSource(source, board.payload?.ownerUserId)) {
        return { envelope: null, error: `Saved comment copies on ${boardKey} are invalid.` };
      }
    }
    const desiredLabelLinks = collectLabeledLinkIds(board.desired);
    const baselineLabelLinks = collectLabeledLinkIds(board.baseline);
    for (const [itemId, source] of Object.entries(board.labelCloneSources || {})) {
      if (!desiredLabelLinks.has(itemId) || baselineLabelLinks.has(itemId)
          || !isValidLabelCloneSource(source, board.payload?.ownerUserId)) {
        return { envelope: null, error: `Saved Link label copies on ${boardKey} are invalid.` };
      }
    }
  }
  const identifiesBoard = (id, shared) => value.boards.some(([key, board]) => board.shared === shared
    && (key === id || board.requestId === id || board.stableId === id));
  const capturedBoard = (id, rootBoard) => Object.entries(value.flight.captured).map(([key, items]) => ({
    key, items, board: savedBoards.get(key)
  })).find(entry => entry.board?.shared === rootBoard?.shared
    && (entry.key === id || entry.board.requestId === id || entry.board.stableId === id));
  const identifiesRestoreBoard = (id, rootBoard, restoreOperation, captured) => {
    if (identifiesBoard(id, rootBoard.shared)) return true;
    if (!restoreOperation || restoreOperation.destination.boardId !== id
        || typeof rootBoard.payload?.ownerUserId !== 'string') return false;
    return Object.keys(captured).some(key => {
      const board = savedBoards.get(key);
      return board?.stableId === id && board.payload?.ownerUserId === rootBoard.payload.ownerUserId;
    });
  };
  const historyBoardIds = entry => entry.boardIds;
  if (value.flight) {
    const rootBoard = savedBoards.get(value.flight.root);
    const operations = Array.isArray(value.flight.body.operations) ? value.flight.body.operations : [];
    const transferFlight = value.flight.kind === 'quick-note-transfer';
    const restoreOperation = operations.find(operation => operation.type === 'item.restoreTo');
    const undoGroup = operations.find(operation => operation.type === 'mutation.undoGroup');
    const invalidSyncedOperation = operations.some(operation => {
      if (operation.type === 'note.sync') {
        const source = capturedBoard(operation.source.boardId, rootBoard);
        const target = capturedBoard(operation.target.boardId, rootBoard);
        const sourcePlacement = source && findNotePlacement(source.items, operation.source.itemId);
        const targetPlacement = target && findNotePlacement(target.items, operation.target.itemId);
        return !sourcePlacement || !targetPlacement
          || sourcePlacement.containerId !== (operation.source.containerId || null)
          || targetPlacement.containerId !== (operation.target.containerId || null)
          || sourcePlacement.item.type !== targetPlacement.item.type;
      }
      if (operation.type === 'note.sharedPatch') {
        const target = capturedBoard(operation.boardId, rootBoard);
        const placement = target && findNotePlacement(target.items, operation.id);
        return !placement || placement.containerId !== (operation.containerId || null)
          || placement.item.data?.syncedNote?.revision !== operation.expectedGroupRevision
          || (Object.hasOwn(operation.changes, 'title') && placement.item.type !== 'document');
      }
      if (operation.type === 'note.convertType') {
        const target = capturedBoard(operation.boardId, rootBoard);
        const placement = target && findNotePlacement(target.items, operation.id);
        const parent = placement?.containerId
          ? target.items.find(item => item.id === placement.containerId) : placement?.item;
        const groupRevision = placement?.item.data?.syncedNote?.revision;
        return !placement || placement.containerId !== (operation.containerId || null)
          || !parent || parent.revision !== operation.expectedItemRevision
          || placement.item.type === operation.targetType
          || (placement.item.data?.syncedNote
            ? operation.expectedGroupRevision !== groupRevision
            : operation.expectedGroupRevision !== undefined);
      }
      if (operation.type === 'labels.createAndAssign') {
        if (operation.boardId !== rootBoard?.stableId) return true;
        const capturedItems = value.flight.captured[value.flight.root];
        const placements = new Map([...walkBoardItemTree(capturedItems)]
          .filter(entry => entry.kind !== 'attached-comment')
          .map(entry => [`${entry.containerId || ''}\u0000${entry.item.id}`, entry.item]));
        return operation.targets.some(targetRef => placements.get(`${targetRef.containerId || ''}\u0000${targetRef.itemId}`)?.type !== 'link');
      }
      return false;
    });
    const deferredPositionFollowup = value.flight.deferredPositionFollowup;
    if (deferredPositionFollowup) {
      const captured = value.flight.captured[value.flight.root];
      const capturedById = new Map(captured.map(item => [item.id, item]));
      if (!rootBoard || value.flight.root !== (rootBoard.shared ? `shared:${rootBoard.stableId}` : rootBoard.stableId)
          || deferredPositionFollowup.rootBoardId !== rootBoard.stableId
          || deferredPositionFollowup.sourceMutationId !== value.flight.body.mutationId
          || value.flight.kind !== 'edit' || value.flight.cloneManifestPending
          || value.flight.cloneSources || value.flight.commentCloneSources || value.flight.labelCloneSources
          || value.flight.body.operations.some(operation => [COLUMN_CONVERSION_OPERATION, 'boards.clone', 'comments.clone', 'labels.clone', 'labels.createAndAssign'].includes(operation.type))
          || value.flight.body.boardRevisions[rootBoard.stableId] === undefined
          || !value.flight.body.operations.some(operation => operation.boardId === rootBoard.stableId)
          || deferredPositionFollowup.positions.some(position => {
            const item = capturedById.get(position.id);
            if (!item || item.x !== position.expectedX || item.y !== position.expectedY
                || itemSection(item) !== 'canvas' || item.data?.locked === true
                || (item.revision !== undefined && (!Number.isSafeInteger(item.revision) || item.revision < 0))) return true;
            if (item.type !== 'arrow') return false;
            return !translateItemPosition({ ...item, section: itemSection(item) },
              position.x - position.expectedX, position.y - position.expectedY);
          })) {
        return { envelope: null, error: 'Saved deferred position changes are invalid.' };
      }
    }
    if (value.flight.positionFollowup || value.flight.durablePositionOnly) {
      const matchingSources = value.flight.positionFollowup
        ? value.past.filter(entry => entry.mutationId === value.flight.positionFollowup.sourceMutationId)
        : [];
      const source = matchingSources[0];
      const followupOperations = operations;
      if (!rootBoard || value.flight.root !== (rootBoard.shared ? `shared:${rootBoard.stableId}` : rootBoard.stableId)
          || value.flight.body.baseRevision !== rootBoard.revision
          || Object.keys(value.flight.body.boardRevisions).length !== 1
          || value.flight.body.boardRevisions[rootBoard.stableId] !== rootBoard.revision
          || followupOperations.some(operation => operation.boardId !== rootBoard.stableId)
          || (value.flight.positionFollowup && (rootBoard.revision !== value.flight.positionFollowup.sourceRootRevision
            || matchingSources.length > 1
            || (source && (value.past.at(-1) !== source || source.root !== value.flight.root
              || source.positionFollowupRevision !== value.flight.positionFollowup.sourceRootRevision))))) {
        return { envelope: null, error: 'Saved position follow-up has no matching source history.' };
      }
      const captured = value.flight.captured[value.flight.root];
      const baseline = rootBoard.baseline;
      const baselineById = new Map(baseline.map(item => [item.id, item]));
      const byId = new Map(captured.map(item => [item.id, item]));
      if (Object.keys(value.flight.captured).length !== 1
          || captured.length !== baseline.length
          || captured.some((item, index) => item.id !== baseline[index]?.id)) {
        return { envelope: null, error: 'Saved position follow-up contains unrelated captured changes.' };
      }
      const operatedIds = new Set();
      const expected = baseline.map(item => structuredClone(item));
      const expectedById = new Map(expected.map(item => [item.id, item]));
      for (const operation of operations) {
        const before = baselineById.get(operation.itemId);
        const after = byId.get(operation.itemId);
        const expectedItem = expectedById.get(operation.itemId);
        if (!before || !after || operatedIds.has(operation.itemId)
            || itemSection(before) !== 'canvas'
            || before.data?.locked === true || operation.boardId !== rootBoard.stableId
            || !Number.isSafeInteger(operation.expectedItemRevision) || operation.expectedItemRevision < 0
            || operation.expectedItemRevision !== before.revision) {
          return { envelope: null, error: 'Saved position follow-up does not match its captured item positions.' };
        }
        if (operation.type === 'item.translate') {
          if (before.type !== 'arrow' || !isItemTranslateOperation(operation)) {
            return { envelope: null, error: 'Saved position follow-up has an invalid arrow translation.' };
          }
          const translated = translateItemPosition({ ...before, section: itemSection(before) }, operation.dx, operation.dy);
          if (!translated) return { envelope: null, error: 'Saved position follow-up has an invalid arrow translation.' };
          expectedItem.x = translated.x;
          expectedItem.y = translated.y;
          expectedItem.data = translated.data;
        } else {
          if (operation.type !== 'item.patch' || !isObject(operation.changes)
              || Object.keys(operation.changes).length === 0
              || Object.keys(operation.changes).some(key => key !== 'x' && key !== 'y')
              || Object.values(operation.changes).some(value => !Number.isFinite(value))) {
            return { envelope: null, error: 'Saved position follow-up has an invalid item position.' };
          }
          if (Object.hasOwn(operation.changes, 'x')) expectedItem.x = operation.changes.x;
          if (Object.hasOwn(operation.changes, 'y')) expectedItem.y = operation.changes.y;
        }
        if (JSON.stringify(expectedItem) !== JSON.stringify(after)) {
          return { envelope: null, error: 'Saved position follow-up does not match its captured item positions.' };
        }
        operatedIds.add(operation.itemId);
      }
      if (expected.some((item, index) => JSON.stringify(item) !== JSON.stringify(captured[index]))) {
        return { envelope: null, error: 'Saved position follow-up contains unrelated captured changes.' };
      }
    }
    const restoreDestinationCaptured = restoreOperation && Object.keys(value.flight.captured).some(key => {
      const board = savedBoards.get(key);
      return board?.stableId === restoreOperation.destination.boardId
        && board.payload?.ownerUserId === rootBoard?.payload?.ownerUserId;
    });
    const pendingCloneTargets = new Set((value.flight.cloneSources || []).map(entry => `${entry.boardKey}\u0000${entry.itemId}`));
    const pendingCommentCloneTargetList = (value.flight.commentCloneSources || []).map(entry => `${entry.boardKey}\u0000${entry.itemId}`);
    const pendingCommentCloneTargets = new Set(pendingCommentCloneTargetList);
    const pendingLabelCloneTargetList = (value.flight.labelCloneSources || []).map(entry => `${entry.boardKey}\u0000${entry.itemId}`);
    const pendingLabelCloneTargets = new Set(pendingLabelCloneTargetList);
    const completedCloneTargets = new Set(operations
      .filter(operation => operation.type === 'boards.clone')
      .flatMap(operation => operation.sources.map(source => source.newBoardId)));
    const completedCommentCloneTargets = new Set(operations
      .filter(operation => operation.type === 'comments.clone')
      .flatMap(operation => operation.sources.map(source => source.newThreadId)));
    const completedLabelCloneTargets = new Set(operations
      .filter(operation => operation.type === 'labels.clone')
      .flatMap(operation => operation.sources.map(source => source.newItemId)));
    const invalidTransferRoot = transferFlight && (!rootBoard
      || Object.keys(value.flight.captured).length !== 1
      || Object.keys(value.flight.accessGenerations).length !== 1
      || !Object.hasOwn(value.flight.captured, value.flight.root)
      || !Object.hasOwn(value.flight.accessGenerations, value.flight.root)
      || value.flight.body.targetBoardId !== rootBoard.stableId
      || value.flight.body.baseRevision > Math.max(rootBoard.revision, rootBoard.remotePayload?.revision || 0)
      || typeof rootBoard.epoch !== 'string' || !value.flight.body.mutationId.startsWith(`${rootBoard.epoch}:`)
      || value.flight.body.mutationId.length <= rootBoard.epoch.length + 1);
    if (!rootBoard || Object.keys(value.flight.captured).some(id => !hasBoardKey(id))
      || Object.keys(value.flight.accessGenerations).some(id => !hasBoardKey(id))
      || invalidTransferRoot
      || invalidSyncedOperation
      || (undoGroup && undoGroup.targetBoardId !== rootBoard.stableId)
      || Object.keys(value.flight.body.boardRevisions || {}).some(id => !identifiesRestoreBoard(id, rootBoard, restoreOperation, value.flight.captured))
      || (restoreOperation && (!restoreDestinationCaptured
        || !identifiesRestoreBoard(restoreOperation.destination.boardId, rootBoard, restoreOperation, value.flight.captured)))
      || pendingCommentCloneTargets.size !== pendingCommentCloneTargetList.length
      || pendingLabelCloneTargets.size !== pendingLabelCloneTargetList.length
      || (value.flight.commentCloneSources || []).some(entry => {
        const destination = savedBoards.get(entry.boardKey);
        return !destination || !hasBoardKey(entry.boardKey)
          || !sameCommentCloneSource(destination.commentCloneSources?.[entry.itemId], entry.source)
          || !Object.hasOwn(value.flight.captured, entry.boardKey)
          || !collectNonemptyCommentIds(destination.desired).has(entry.itemId)
          || collectNonemptyCommentIds(destination.baseline).has(entry.itemId)
          || !collectNonemptyCommentIds(value.flight.captured[entry.boardKey]).has(entry.itemId);
      })
      || (value.flight.labelCloneSources || []).some(entry => {
        const destination = savedBoards.get(entry.boardKey);
        return !destination || !hasBoardKey(entry.boardKey)
          || !sameLabelCloneSource(destination.labelCloneSources?.[entry.itemId], entry.source)
          || !Object.hasOwn(value.flight.captured, entry.boardKey)
          || !collectLabeledLinkIds(destination.desired).has(entry.itemId)
          || collectLabeledLinkIds(destination.baseline).has(entry.itemId)
          || !collectLabeledLinkIds(value.flight.captured[entry.boardKey]).has(entry.itemId);
      })
      || (value.flight.cloneSources || []).some(entry => {
        const destination = savedBoards.get(entry.boardKey);
        return !destination || !hasBoardKey(entry.boardKey)
          || !sameBoardCloneSource(destination.cloneSources?.[entry.itemId], entry.source)
          || !Object.hasOwn(value.flight.captured, entry.boardKey)
          || !collectBoardCardIds(destination.desired).has(entry.itemId)
          || collectBoardCardIds(destination.baseline).has(entry.itemId)
          || !collectBoardCardIds(value.flight.captured[entry.boardKey]).has(entry.itemId);
      }) || [...savedBoards].some(([boardKey, board]) => Object.keys(board.cloneSources || {}).some(itemId => {
        if (!Object.hasOwn(value.flight.captured, boardKey)
            || !collectBoardCardIds(value.flight.captured[boardKey]).has(itemId)
            || collectBoardCardIds(board.baseline).has(itemId)) return false;
        return !pendingCloneTargets.has(`${boardKey}\u0000${itemId}`) && !completedCloneTargets.has(itemId);
      }) || [...Object.keys(board.commentCloneSources || {})].some(threadId => {
        if (!Object.hasOwn(value.flight.captured, boardKey)
            || !collectNonemptyCommentIds(value.flight.captured[boardKey]).has(threadId)
            || collectNonemptyCommentIds(board.baseline).has(threadId)) return false;
        return !pendingCommentCloneTargets.has(`${boardKey}\u0000${threadId}`)
          && !completedCommentCloneTargets.has(threadId);
      }) || [...Object.keys(board.labelCloneSources || {})].some(itemId => {
        if (!Object.hasOwn(value.flight.captured, boardKey)
            || !collectLabeledLinkIds(value.flight.captured[boardKey]).has(itemId)
            || collectLabeledLinkIds(board.baseline).has(itemId)) return false;
        return !pendingLabelCloneTargets.has(`${boardKey}\u0000${itemId}`)
          && !completedLabelCloneTargets.has(itemId);
      }))) {
      return { envelope: null, error: 'Saved pending changes refer to missing boards.' };
    }
  }
  for (const history of [...(value.past || []), ...(value.future || [])]) {
    const rootBoard = savedBoards.get(history.root);
    const undoGroup = history.inverseOperations.find(operation => operation.type === 'mutation.undoGroup');
    const sameOwnerBoard = id => typeof rootBoard?.payload?.ownerUserId === 'string'
      && [...savedBoards.values()].some(board => board.stableId === id
        && board.payload?.ownerUserId === rootBoard.payload.ownerUserId);
    if (!rootBoard || (undoGroup && undoGroup.targetBoardId !== rootBoard.stableId)
        || (history.positionFollowupRevision !== undefined
          && (!history.boardIds.includes(rootBoard.stableId)
            || history.boardRevisions[rootBoard.stableId] > history.positionFollowupRevision
            || history.inverseOperations[0].targetBoardId !== rootBoard.stableId))
        || historyBoardIds(history).some(id => !identifiesBoard(id, rootBoard.shared) && !sameOwnerBoard(id))) {
      return { envelope: null, error: 'Saved history refers to missing boards.' };
    }
  }
  const historyFloors = new Map();
  for (const board of savedBoards.values()) {
    for (const payload of [board.payload, board.remotePayload]) {
      const floor = payload?.historyFloor;
      if (Number.isSafeInteger(floor) && floor > (historyFloors.get(board.stableId) || 0)) {
        historyFloors.set(board.stableId, floor);
      }
    }
  }
  const prunedHistory = pruneHistoryForFloors(value.past || [], value.future || [], historyFloors);
  value.past = prunedHistory.past;
  value.future = prunedHistory.future;
  if (!['saved', 'saving', 'error', 'conflict'].includes(value.status)) return { envelope: null, error: 'Saved recovery status is invalid.' };
  if (typeof value.error !== 'string') return { envelope: null, error: 'Saved recovery message is invalid.' };
  if (value.protocolBlocked !== undefined && typeof value.protocolBlocked !== 'boolean') {
    return { envelope: null, error: 'Saved recovery compatibility state is invalid.' };
  }
  if (value.protocolBlocked && (!value.flight || value.status !== 'conflict')) {
    return { envelope: null, error: 'Saved recovery has an invalid save-blocked state.' };
  }
  if (!Number.isSafeInteger(value.protocolVersion) || value.protocolVersion < 1) {
    return { envelope: null, error: 'Saved recovery data has an invalid protocol version.' };
  }
  if (value.protocolVersion !== BOARD_OPERATION_PROTOCOL_VERSION) {
    const isCleanOlderProtocol = value.protocolVersion < BOARD_OPERATION_PROTOCOL_VERSION
      && value.status === 'saved'
      && value.error === ''
      && value.protocolBlocked !== true
      && value.flight === null
      && value.boards.every(([, board]) => JSON.stringify(board.baseline) === JSON.stringify(board.desired)
        && Object.keys(board.cloneSources || {}).length === 0
        && Object.keys(board.commentCloneSources || {}).length === 0
        && Object.keys(board.labelCloneSources || {}).length === 0);
    if (isCleanOlderProtocol) return { envelope: null, error: null };
    return { envelope: null, error: 'Saved recovery data came from an incompatible app or server version. Download it before updating.' };
  }
  return { envelope: value, error: null };
};
