import {
  collectBoardCardIds, isValidBoardCloneSources, isValidBoardCloneSource, isValidCloneEntityId, sameBoardCloneSource
} from './cloneIntents';
import { hasValidItemSection, itemSection } from '../../../shared/domain/itemSections';
import { isItemTranslateOperation, translateItemPosition } from '../../../shared/domain/itemTranslation';
import { validateTodoTasks } from '../../../shared/domain/todoContent';
import { validateCommentMessages } from '../../../shared/domain/commentContent';
import { validateCommentOperation } from '../../../shared/domain/commentOperations';
import { validateItemReactionOperation } from '../../../shared/domain/itemReactions';
import { validateCommentCloneOperation } from '../../../shared/domain/commentClone';
import { validateLabelCloneOperation } from '../../../shared/domain/labelClone';
import { validateTrashRestoreOperation } from '../../../shared/domain/trashRestore';
import { COLUMN_CONVERSION_OPERATION, validateColumnConversion } from '../../../shared/domain/columnConversion';
import { validateTableContent } from '../../../shared/domain/tableContent';
import { collectNonemptyCommentIds, isValidCommentCloneSources, isValidCommentCloneSource, sameCommentCloneSource } from '../../../cards/comment/commentCloneIntents';
import {
  collectLabelCloneTargetIds, findLabeledItem, isValidLabelCloneSource,
  isValidLabelCloneSourceForDestination, sameLabelCloneSource
} from '../labels/labelCloneIntents';
import { isSafeCrossOwnerLabelCopyItem } from '../../../shared/domain/crossOwnerLabelCopy';
import { BOARD_ITEM_TYPE_SET, canBeColumnCard, supportsAttachedComments } from '../../../shared/domain/itemTypes';
import { BOARD_OPERATION_PROTOCOL_VERSION } from '../../../shared/config/boardProtocol';
import { MAX_BOARD_ITEMS, MAX_CLONE_SUBTREE_BOARDS, MAX_CLONE_SUBTREE_ITEMS, MAX_ITEM_DATA_BYTES, MAX_OPERATIONS } from '../../../shared/domain/limits';
import { isValidMutationUndoGroup } from '../../../shared/domain/undoGroup';
import { isItemAccentColor, isNoteBackgroundColor } from '../../../shared/domain/itemColor';
import { validateNoteContent } from '../../../shared/domain/noteContent';
import { walkBoardItemTree } from '../../../shared/domain/boardItems';
import { isLabelableItemType } from '../../../shared/domain/itemLabels';
import { isValidBoardBackground, isValidBoardBackgroundOperation } from '../../../shared/domain/boardBackground';
import { collectMentionCloneIds, isValidMentionCloneSource, sameMentionCloneSource } from './mentionCloneIntents';
import { validateMentionCloneOperation } from '../../../shared/domain/mentionClone';
import { validateTablePasteOperation } from '../../../shared/domain/tablePaste';
import { validateTaskAssignmentCloneOperation, validateTaskAssignmentOperation, validateTaskCutOperation, validateTaskCutPasteOperation } from '../../../shared/domain/taskAssignments';
import { collectTodoTaskIds, isValidTaskAssignmentCloneSource, isValidTaskAssignmentCloneSources, sameTaskAssignmentCloneSource } from './taskAssignmentCloneIntents';
import { isValidTodoSharedCloneSource, sameTodoSharedCloneSource } from './todoSharedCloneIntents';
import { isSafeCrossOwnerTodoCopyItem, validateTodoSharedCloneOperation } from '../../../shared/domain/todoSharedClone';
import { NOTE_CONVERT_TYPE_OPERATION } from '../../../shared/domain/operationTypes';

export const RECOVERY_VERSION = 4;

const isObject = (value: any) => value !== null && typeof value === 'object' && !Array.isArray(value);
const validId = isValidCloneEntityId;
const validSyncDuplicatePrompt = (value: any) => isObject(value)
  && Object.keys(value).length === 3
  && Object.keys(value).every(key => ['state', 'sourceBoardId', 'sourceItemId'].includes(key))
  && ['pending', 'dismissed'].includes(value.state)
  && validId(value.sourceBoardId) && validId(value.sourceItemId);
const validTaskData = (data: any, { nested = false, type = null }: any = {}) => {
  if (!isObject(data)) return false;
  if (!validTaskDataContent(data, type)) return false;
  if (!validTaskDataThreads(data, type)) return false;
  if ((type === 'comment' || (type === null && Object.hasOwn(data, 'messages')))
      && validateCommentMessages(data.messages)) return false;
  return validTaskDataCards(data, nested, type);
};
const validTaskDataThreads = (data: any, type: any) => {
  if (type && !supportsAttachedComments(type) && Object.hasOwn(data, 'attachedComments')) return false;
  if ((type === null || supportsAttachedComments(type)) && Object.hasOwn(data, 'attachedComments')
      && !validAttachedCommentThreads(data, type)) return false;
  return true;
};
const validTaskDataContent = (data: any, type: any) => {
  if (Object.hasOwn(data, 'syncDuplicatePrompt')
      && (!['note', 'document'].includes(type) || !validSyncDuplicatePrompt(data.syncDuplicatePrompt))) return false;
  const hasTableFields = ['rows', 'columns', 'cells'].some(field => Object.hasOwn(data, field));
  if (type === 'table' || (type === null && hasTableFields)) {
    if (validateTableContent(data)) return false;
  }
  if (type === 'todo') {
    if (!Array.isArray(data.tasks) || validateTodoTasks(data.tasks)
        || (data.deleteTasksDismissed !== undefined && typeof data.deleteTasksDismissed !== 'boolean')) return false;
  } else if (Object.hasOwn(data, 'tasks') && validateTodoTasks(data.tasks)) return false;
  return true;
};
const validAttachedCommentTaskId = (thread: any, data: any, type: any) => thread.taskId === undefined
  || ((type === null || type === 'todo') && validId(thread.taskId)
    && Array.isArray(data.tasks) && data.tasks.some((task: any) => task.id === thread.taskId));
const validAttachedCommentThread = (thread: any, data: any, type: any) => isObject(thread) && validId(thread.id)
  && thread.type === 'comment' && isObject(thread.data) && !Object.hasOwn(thread, 'section')
  && validAttachedCommentTaskId(thread, data, type)
  && ((thread.x === undefined && thread.y === undefined)
    || (Number.isFinite(thread.x) && Number.isFinite(thread.y)))
  && validTaskData(thread.data, { nested: true, type: 'comment' });
const validAttachedCommentThreads = (data: any, type: any) => Array.isArray(data.attachedComments)
  && data.attachedComments.length <= MAX_BOARD_ITEMS
  && data.attachedComments.every((thread: any) => validAttachedCommentThread(thread, data, type));
const validTaskDataCards = (data: any, nested: any, type: any) => {
  if (type && type !== 'todo' && Object.hasOwn(data, 'tasks')) return false;
  if (type && type !== 'column' && Object.hasOwn(data, 'cards')) return false;
  if (!Object.hasOwn(data, 'cards')) return true;
  if (nested || !Array.isArray(data.cards)) return false;
  return data.cards.every((card: any) => isObject(card) && BOARD_ITEM_TYPE_SET.has(card.type)
    && canBeColumnCard(card) && isObject(card.data)
    && !Object.hasOwn(card, 'section') && validTaskData(card.data, { nested: true, type: card.type }));
};
const validItemTaskData = (item: any) => isObject(item) && validTaskData(item.data, { type: item.type });
const validItems = (value: any) => Array.isArray(value) && value.every(item => isObject(item)
  && typeof item.id === 'string' && typeof item.type === 'string'
  && Number.isFinite(item.x) && Number.isFinite(item.y) && isObject(item.data)
  && hasValidItemSection(item) && validItemTaskData(item))
  && new Set<any>([...walkBoardItemTree(value)].map(entry => entry.item.id)).size
    === [...walkBoardItemTree(value)].length;
const validReferenceAccessProjection = (value: any) => hasOnlyKeys(value,
  ['revision', 'shortcutTargets', 'visibleReferenceIds'])
  && Number.isSafeInteger(value.revision) && value.revision >= 0
  && isObject(value.shortcutTargets)
  && Object.keys(value.shortcutTargets).length <= MAX_CLONE_SUBTREE_ITEMS
  && Object.entries<any>(value.shortcutTargets).every(([id, targetId]) => validId(id)
    && (targetId === null || validId(targetId)))
  && Array.isArray(value.visibleReferenceIds)
  && value.visibleReferenceIds.length <= MAX_CLONE_SUBTREE_ITEMS
  && value.visibleReferenceIds.every(validId)
  && new Set<any>(value.visibleReferenceIds).size === value.visibleReferenceIds.length;
const validOptionalRevision = (value: any) => value === undefined || (Number.isSafeInteger(value) && value >= 0);
const validChildRevisions = (value: any) => value === undefined || (isObject(value)
  && Object.entries<any>(value).every(([id, revision]) => validId(id)
    && (revision === null || (Number.isSafeInteger(revision) && revision >= 0))));
const validPayloadShape = (value: any) => isObject(value)
  && (value.background === undefined || isValidBoardBackground(value.background))
  && (value.isTemplate === undefined || typeof value.isTemplate === 'boolean')
  && (value.kind === 'board' || value.kind === 'home')
  && (value.containerMode === undefined || value.containerMode === 'board' || (value.containerMode === 'column' && value.kind === 'board'));
const validPayload = (value: any) => validPayloadShape(value)
  && validChildRevisions(value.childRevisions)
  && (value.referenceAccessProjection === undefined || validReferenceAccessProjection(value.referenceAccessProjection))
  && typeof value.boardId === 'string' && value.boardId.length > 0
  && (value.items === undefined || validItems(value.items))
  && validOptionalRevision(value.revision)
  && validOptionalRevision(value.historyFloor);
const hasOnlyKeys = (value: any, required: any, optional: any[] = []) => isObject(value)
  && required.every((key: any) => Object.prototype.hasOwnProperty.call(value, key))
  && Object.keys(value).every(key => required.includes(key) || optional.includes(key));
const findNotePlacement = (items: any, itemId: any) => {
  for (const item of items || []) {
    if (['note', 'document'].includes(item?.type) && item.id === itemId) return { item, containerId: null };
    if (item?.type !== 'column') continue;
    const card = (item.data?.cards || []).find((candidate: any) => ['note', 'document'].includes(candidate?.type) && candidate.id === itemId);
    if (card) return { item: card, containerId: item.id };
  }
  return null;
};
const findTaskHost = (items: any, hostId: any, cardId: any) => {
  const host = (items || []).find((item: any) => item?.id === hostId);
  if (!host) return null;
  if (cardId === undefined) return { host, target: host };
  if (host.type !== 'column') return null;
  const target = (host.data?.cards || []).find((card: any) => card?.id === cardId);
  return target ? { host, target } : null;
};
const collectTaskIds = (tasks: any) => {
  const ids = new Set<any>();
  const visit = (entries: any) => {
    for (const task of entries || []) {
      if (validId(task?.id)) ids.add(task.id);
      visit(task?.children);
    }
  };
  visit(tasks);
  return ids;
};
const validSyncedNoteCopies = (value: any, board: any, boardKey: any) => isObject(value)
  && Object.entries<any>(value).every(([targetId, intent]) => {
    const source = intent?.source;
    const target: any = findNotePlacement(board.desired, targetId);
    const baselineTarget = findNotePlacement(board.baseline, targetId);
    const sourcePlacement: any = findNotePlacement(board.desired, source?.itemId);
    return validId(targetId) && targetId !== source?.itemId && !baselineTarget && Boolean(target) && Boolean(sourcePlacement)
      && !target.item.data?.syncedNote
      && hasOnlyKeys(intent, ['source'], ['expectedGroupRevision'])
      && validSyncedNoteCopySource(source, board, boardKey)
      && sourcePlacement.containerId === source.containerId
      && sourcePlacement.item.type === target.item.type
      && validOptionalGroupRevision(intent.expectedGroupRevision);
  });
const validSyncedNoteCopySource = (source: any, board: any, boardKey: any) => hasOnlyKeys(source, ['boardKey', 'boardId', 'itemId', 'containerId'])
  && source.boardKey === boardKey && source.boardId === board.stableId
  && validId(source.itemId) && (source.containerId === null || validId(source.containerId));
const validOptionalGroupRevision = (value: any) => value === undefined || (Number.isSafeInteger(value) && value > 0);
const validSavedBoardLabelSources = (value: any) => {
  if (value.labelCloneSources === undefined) return true;
  if (!isObject(value.labelCloneSources)) return false;
  const ownerUserId = value.payload?.ownerUserId;
  if (typeof ownerUserId !== 'string') return Object.keys(value.labelCloneSources).length === 0;
  return Object.entries<any>(value.labelCloneSources).every(([itemId, source]) =>
    isValidLabelCloneSourceForDestination(source, ownerUserId)
    && (source.ownerUserId === ownerUserId || (source.namespace === 'shared'
      && isSafeCrossOwnerLabelCopyItem(findLabeledItem(value.desired, itemId)))));
};
const findTodoItem = (items: any, itemId: any) => {
  for (const item of items || []) {
    if (item?.id === itemId) return item;
    if (item?.type === 'column') {
      const nested = (item.data?.cards || []).find((card: any) => card?.id === itemId);
      if (nested) return nested;
    }
  }
  return null;
};
const validSavedTodoSharedCloneSources = (value: any) => {
  if (value.todoSharedCloneSources === undefined) return true;
  if (!isObject(value.todoSharedCloneSources)) return false;
  return Object.entries<any>(value.todoSharedCloneSources).every(([itemId, source]) => {
    const target = findTodoItem(value.desired, itemId);
    return isValidTodoSharedCloneSource(source, value.payload?.ownerUserId)
      && isSafeCrossOwnerTodoCopyItem(target)
      && source.tasks.length === target.data.tasks.length;
  });
};
const validBoard = (value: any) => hasOnlyKeys(value,
  ['baseline', 'desired', 'revision', 'shared', 'stableId', 'requestId', 'payload', 'cloneSources'],
  ['archiveImportPending', 'commentCloneSources', 'labelCloneSources', 'mentionCloneSources', 'syncedNoteCopies',
   'taskAssignmentCloneSources', 'todoSharedCloneSources', 'epoch', 'accessRole', 'remotePayload', 'accessGeneration', 'remoteAccessGeneration', 'rejectedBaseRevision'])
  && (value.archiveImportPending === undefined || value.archiveImportPending === true)
  && validBoardState(value)
  && validBoardCloneSources(value)
  && validBoardCommentCloneSources(value)
  && validSavedBoardLabelSources(value)
  && validBoardMentionCloneSources(value)
  && (value.syncedNoteCopies === undefined
    || validSyncedNoteCopies(value.syncedNoteCopies, value, value.shared ? `shared:${value.stableId}` : value.stableId))
  && (value.taskAssignmentCloneSources === undefined
    || isValidTaskAssignmentCloneSources(value.taskAssignmentCloneSources, value.payload?.ownerUserId))
  && validSavedTodoSharedCloneSources(value);
const validBoardState = (value: any) => validItems(value.baseline) && validItems(value.desired)
  && Number.isSafeInteger(value.revision) && value.revision >= 0
  && (value.epoch === undefined || value.epoch === null || typeof value.epoch === 'string')
  && typeof value.shared === 'boolean'
  && typeof value.stableId === 'string' && value.stableId.length > 0
  && validBoardAccessState(value);
const validBoardAccessState = (value: any) => typeof value.requestId === 'string' && value.requestId.length > 0
  && validPayload(value.payload)
  && (value.remotePayload === undefined || validPayload(value.remotePayload))
  && (value.accessRole === undefined || value.accessRole === null || ['owner', 'editor', 'viewer'].includes(value.accessRole))
  && validOptionalRevision(value.accessGeneration)
  && validOptionalRevision(value.remoteAccessGeneration)
  && validOptionalRevision(value.rejectedBaseRevision)
  && (value.rejectedBaseRevision === undefined || value.rejectedBaseRevision <= value.revision);
const validBoardCloneSources = (value: any) => (isObject(value.cloneSources) && !Object.keys(value.cloneSources).length)
  || (typeof value.payload?.ownerUserId === 'string'
    && isValidBoardCloneSources(value.cloneSources, value.payload.ownerUserId));
const validBoardCommentCloneSources = (value: any) => value.commentCloneSources === undefined
  || (isObject(value.commentCloneSources) && (!Object.keys(value.commentCloneSources).length
    || (typeof value.payload?.ownerUserId === 'string'
      && isValidCommentCloneSources(value.commentCloneSources, value.payload.ownerUserId))));
const validBoardMentionCloneSources = (value: any) => value.mentionCloneSources === undefined
  || (isObject(value.mentionCloneSources) && (!Object.keys(value.mentionCloneSources).length
    || (typeof value.payload?.ownerUserId === 'string'
      && Object.values<any>(value.mentionCloneSources).every(source => isValidMentionCloneSource(source, value.payload.ownerUserId)))));
const validSyncedPlacement = (value: any) => hasOnlyKeys(value, ['boardId', 'itemId'], ['containerId'])
  && validId(value.boardId) && validId(value.itemId)
  && (value.containerId === undefined || validId(value.containerId));
const validNoteSyncOperation = (operation: any) => hasOnlyKeys(operation, ['type', 'source', 'target'], ['expectedGroupRevision'])
  && validSyncedPlacement(operation.source) && validSyncedPlacement(operation.target)
  && validOptionalGroupRevision(operation.expectedGroupRevision);
const validNoteSharedPatchOperation = (operation: any) => hasOnlyKeys(operation,
  ['type', 'boardId', 'id', 'expectedItemRevision', 'expectedGroupRevision', 'changes'], ['containerId'])
  && validId(operation.boardId) && validId(operation.id)
  && (operation.containerId === undefined || validId(operation.containerId))
  && Number.isSafeInteger(operation.expectedItemRevision) && operation.expectedItemRevision >= 0
  && Number.isSafeInteger(operation.expectedGroupRevision) && operation.expectedGroupRevision > 0
  && validNoteSharedPatchChanges(operation);
const validNoteSharedPatchChanges = (operation: any) => isObject(operation.changes) && Object.keys(operation.changes).length > 0
  && Object.keys(operation.changes).every(key => ['content', 'color', 'backgroundColor', 'title'].includes(key))
  && validNoteSharedPatchValues(operation);
const validNoteSharedPatchValues = (operation: any) => (!Object.hasOwn(operation.changes, 'content') || !validateNoteContent(operation.changes.content))
  && (!Object.hasOwn(operation.changes, 'color') || operation.changes.color === null || isItemAccentColor(operation.changes.color))
  && (!Object.hasOwn(operation.changes, 'backgroundColor') || isNoteBackgroundColor(operation.changes.backgroundColor))
  && (!Object.hasOwn(operation.changes, 'title') || (typeof operation.changes.title === 'string'
    && new TextEncoder().encode(operation.changes.title).byteLength <= MAX_ITEM_DATA_BYTES));
const validNoteConversionOperation = (operation: any) => hasOnlyKeys(operation,
  ['type', 'boardId', 'id', 'expectedItemRevision', 'targetType'], ['containerId', 'expectedGroupRevision'])
  && operation.type === NOTE_CONVERT_TYPE_OPERATION && validId(operation.boardId) && validId(operation.id)
  && (operation.containerId === undefined || validId(operation.containerId))
  && Number.isSafeInteger(operation.expectedItemRevision) && operation.expectedItemRevision >= 0
  && ['note', 'document'].includes(operation.targetType)
  && validOptionalGroupRevision(operation.expectedGroupRevision);
const validLabelCreateAndAssignOperation = (operation: any) => hasOnlyKeys(operation,
  ['type', 'boardId', 'label', 'targets'])
  && operation.type === 'labels.createAndAssign' && validId(operation.boardId)
  && hasOnlyKeys(operation.label, ['name', 'color'])
  && typeof operation.label.name === 'string' && operation.label.name.trim() === operation.label.name
  && operation.label.name.length >= 1 && operation.label.name.length <= 30
  && isItemAccentColor(operation.label.color)
  && Array.isArray(operation.targets) && operation.targets.length > 0
  && operation.targets.length <= MAX_BOARD_ITEMS
  && operation.targets.every((target: any) => hasOnlyKeys(target, ['itemId'], ['containerId'])
    && validId(target.itemId) && (target.containerId === undefined || validId(target.containerId)))
  && new Set<any>(operation.targets.map((target: any) => target.itemId)).size === operation.targets.length;
const validOperation = (operation: any) => isObject(operation) && typeof operation.type === 'string'
  && ['expectedItemRevision', 'expectedBoardRevision', 'expectedDestinationRevision'].every(field => (
    operation[field] === undefined || (Number.isSafeInteger(operation[field]) && operation[field] >= 0)
  ))
  && validNoteOperation(operation)
  && validBoardOperation(operation)
  && validDomainOperation(operation);
const validNoteOperation = (operation: any) => (operation.type !== 'note.sync' || validNoteSyncOperation(operation))
  && (operation.type !== 'note.sharedPatch' || validNoteSharedPatchOperation(operation))
  && (operation.type !== NOTE_CONVERT_TYPE_OPERATION || validNoteConversionOperation(operation));
const validBoardOperation = (operation: any) => (operation.type !== 'board.background' || isValidBoardBackgroundOperation(operation))
  && (operation.type !== 'board.template' || validBoardTemplateOperation(operation))
  && (operation.type !== 'board.applyTemplate' || validApplyTemplateOperation(operation))
  && (operation.type !== 'labels.createAndAssign' || validLabelCreateAndAssignOperation(operation))
  && (operation.type !== 'boards.clone' || validBoardsCloneOperation(operation));
const validRevisionEntries = (revisions: any) => Object.entries<any>(revisions).every(([id, revision]) => validId(id)
  && Number.isSafeInteger(revision) && revision >= 0);
const validBoardTemplateOperation = (operation: any) => hasOnlyKeys(operation,
  ['type', 'expectedBoardRevision', 'isTemplate'], ['boardId'])
  && (operation.boardId === undefined || validId(operation.boardId))
  && Number.isSafeInteger(operation.expectedBoardRevision) && operation.expectedBoardRevision >= 0
  && typeof operation.isTemplate === 'boolean';
const validApplyTemplateOperation = (operation: any) => hasOnlyKeys(operation,
  ['type', 'templateBoardId', 'sourceRevisions'])
  && validId(operation.templateBoardId) && isObject(operation.sourceRevisions)
  && Object.keys(operation.sourceRevisions).length > 0
  && Object.keys(operation.sourceRevisions).length <= MAX_CLONE_SUBTREE_BOARDS
  && validRevisionEntries(operation.sourceRevisions)
  && Object.hasOwn(operation.sourceRevisions, operation.templateBoardId);
const validBoardsCloneOperation = (operation: any) => Array.isArray(operation.sources) && operation.sources.length > 0
  && operation.sources.every((source: any) => isObject(source) && validId(source.sourceBoardId) && validId(source.newBoardId))
  && new Set<any>(operation.sources.map((source: any) => source.newBoardId)).size === operation.sources.length
  && isObject(operation.sourceRevisions) && Object.keys(operation.sourceRevisions).length > 0
  && validRevisionEntries(operation.sourceRevisions)
  && operation.sources.every((source: any) => Object.hasOwn(operation.sourceRevisions, source.sourceBoardId));
const validCloneDomainOperation = (operation: any) => (operation.type !== 'comments.clone' || !validateCommentCloneOperation(operation))
  && (operation.type !== 'labels.clone' || !validateLabelCloneOperation(operation))
  && (operation.type !== 'mentions.clone' || !validateMentionCloneOperation(operation))
  && (operation.type !== 'todos.cloneShared' || !validateTodoSharedCloneOperation(operation))
  && (operation.type !== COLUMN_CONVERSION_OPERATION || !validateColumnConversion(operation))
  && (operation.type !== 'item.restoreTo' || !validateTrashRestoreOperation(operation))
  && (operation.type !== 'item.translate' || isItemTranslateOperation(operation));
const validTaskDomainOperation = (operation: any) => (!operation.type.startsWith('comment.') || (operation.expectedItemRevision !== undefined && !validateCommentOperation(operation)))
  && (operation.type !== 'item.react' || !validateItemReactionOperation(operation))
  && (operation.type !== 'task.assign' || !validateTaskAssignmentOperation(operation))
  && (operation.type !== 'task.cut' || !validateTaskCutOperation(operation))
  && (operation.type !== 'tasks.cloneAssignments' || !validateTaskAssignmentCloneOperation(operation))
  && (operation.type !== 'tasks.pasteCutAssignments' || !validateTaskCutPasteOperation(operation))
  && (operation.type !== 'table.paste' || !validateTablePasteOperation(operation));
const validDomainOperation = (operation: any) => validCloneDomainOperation(operation)
  && validTaskDomainOperation(operation)
  && (!Object.hasOwn(operation, 'item') || validItemTaskData(operation.item))
  && (!isObject(operation.changes) || !Object.hasOwn(operation.changes, 'data')
    || validTaskData(operation.changes.data, { type: operation.changes.type || null }));
const validOperations = (value: any) => Array.isArray(value) && value.every(operation => (
  operation?.type === 'mutation.undoGroup' ? isValidMutationUndoGroup(operation) : validOperation(operation)
)) && (!value.some(operation => operation?.type === 'mutation.undoGroup') || value.length === 1);
const validDurableRequestMarker = (value: any, boards: any[] = []) => {
  if (value.durableRequest === undefined) return true;
  if (value.durableRequest !== 'todo-task-delete' || value.kind !== 'edit') return false;
  const operations = value.body?.operations;
  const patch = operations?.at(-1);
  if (!validTodoDeletePatchShape(operations, patch)) return false;
  const captured = value.captured?.[value.root];
  const placement: any = findTaskHost(captured, patch.itemId, patch.cardId);
  const rootBoard = boards.find(([key]) => key === value.root)?.[1];
  if (!validTodoDeletePlacement(placement, patch, rootBoard)) return false;
  const beforeIds = collectTaskIds(placement.target.data.tasks);
  const afterIds = collectTaskIds(patch.changes.data.tasks);
  const removedIds = new Set<any>([...beforeIds].filter(id => !afterIds.has(id)));
  const addedIds = [...afterIds].filter(id => !beforeIds.has(id));
  if (removedIds.size === 0 || (addedIds.length > 0 && !isEmptyTaskFallback(patch, beforeIds, removedIds, addedIds))) return false;
  const threadIds = collectDeletedTaskThreadIds(operations, patch, placement, removedIds);
  if (!threadIds) return false;
  return validRemovedTaskThreads(placement, patch, removedIds, threadIds);
};
const validTodoDeletePatchShape = (operations: any, patch: any) => Array.isArray(operations) && operations.length > 0
  && ['item.patch', 'nested-card.patch'].includes(patch?.type)
  && isObject(patch.changes) && Object.keys(patch.changes).length === 1
  && Object.hasOwn(patch.changes, 'data') && isObject(patch.changes.data)
  && Array.isArray(patch.changes.data.tasks)
  && operations.slice(0, -1).every((operation: any) => operation?.type === 'comment.thread.delete');
const validTodoDeletePlacement = (placement: any, patch: any, rootBoard: any) => Boolean(placement)
  && patch.type === (patch.cardId === undefined ? 'item.patch' : 'nested-card.patch')
  && Boolean(rootBoard) && patch.boardId === rootBoard.stableId
  && patch.expectedItemRevision === placement.host.revision
  && placement.target.type === 'todo' && Array.isArray(placement.target.data?.tasks);
const isEmptyTaskFallback = (patch: any, beforeIds: any, removedIds: any, addedIds: any) => addedIds.length === 1
  && beforeIds.size === removedIds.size
  && patch.changes.data.tasks.length === 1 && patch.changes.data.tasks[0]?.id === addedIds[0]
  && hasOnlyKeys(patch.changes.data.tasks[0], ['id', 'content', 'completed', 'depth'])
  && patch.changes.data.tasks[0].completed === false && patch.changes.data.tasks[0].depth === 0
  && JSON.stringify(patch.changes.data.tasks[0].content) === JSON.stringify({
    type: 'doc', content: [{ type: 'paragraph' }]
  });
const matchesDeletePatch = (operation: any, patch: any) => operation.boardId === patch.boardId
  && operation.itemId === patch.itemId
  && (operation.cardId ?? undefined) === (patch.cardId ?? undefined)
  && operation.expectedItemRevision === patch.expectedItemRevision;
const collectDeletedTaskThreadIds = (operations: any, patch: any, placement: any, removedIds: any) => {
  const threadIds = new Set<any>();
  for (const operation of operations.slice(0, -1)) {
    if (!matchesDeletePatch(operation, patch)
        || !validId(operation.threadId) || threadIds.has(operation.threadId)) return null;
    threadIds.add(operation.threadId);
    const thread = (placement.target.data.attachedComments || []).find((entry: any) => entry?.id === operation.threadId);
    if (!thread || !removedIds.has(thread.taskId)) return null;
  }
  return threadIds;
};
const validRemovedTaskThreads = (placement: any, patch: any, removedIds: any, threadIds: any) => {
  const removedTaskThreads = (placement.target.data.attachedComments || [])
    .filter((thread: any) => removedIds.has(thread?.taskId));
  if (removedTaskThreads.length !== threadIds.size
      || removedTaskThreads.some((thread: any) => !threadIds.has(thread.id))) return false;
  if (Array.isArray(placement.target.data.attachedComments)
      && (!Array.isArray(patch.changes.data.attachedComments)
        || patch.changes.data.attachedComments.some((thread: any) => removedIds.has(thread?.taskId)))) return false;
  return true;
};
const validFlightHeader = (value: any) => hasOnlyKeys(value,
  ['root', 'kind', 'captured', 'accessGenerations', 'body'],
  ['cloneManifestPending', 'cloneSources', 'commentCloneSources', 'labelCloneSources', 'mentionCloneSources', 'taskAssignmentCloneSources', 'todoSharedCloneSources', 'quickNoteSourceId', 'positionFollowup',
    'deferredPositionFollowup', 'durablePositionOnly', 'durableRequest'])
  && typeof value.root === 'string' && isObject(value.captured) && Object.hasOwn(value.captured, value.root)
  && Object.values<any>(value.captured).every(validItems)
  && isObject(value.accessGenerations) && Object.values<any>(value.accessGenerations).every((generation: any) => Number.isSafeInteger(generation) && generation >= 0);
const validCrossOwnerLabelCopies = (entries: any, boardForKey: any, itemsForKey: any) => entries.every((entry: any) => {
  const board = boardForKey(entry.boardKey);
  return Boolean(board && isValidLabelCloneSourceForDestination(entry.source, board.payload?.ownerUserId)
    && (entry.source.ownerUserId === board.payload?.ownerUserId
      || (entry.source.namespace === 'shared'
        && isSafeCrossOwnerLabelCopyItem(findLabeledItem(itemsForKey(entry.boardKey), entry.itemId)))));
});
const CLONE_SOURCE_FIELDS = ['cloneSources', 'commentCloneSources', 'labelCloneSources', 'mentionCloneSources', 'taskAssignmentCloneSources', 'todoSharedCloneSources'];
const isPositionPatchOperation = (operation: any) => operation.type === 'item.patch' && validId(operation.itemId)
  && isObject(operation.changes) && Object.keys(operation.changes).length > 0
  && Object.keys(operation.changes).every((key): boolean => key === 'x' || key === 'y')
  && Object.values<any>(operation.changes).every(Number.isFinite);
const validFlightBody = (value: any, boards: any) => hasOnlyKeys(value.body, ['mutationId', 'baseRevision', 'boardRevisions', 'operations'], ['source'])
  && (value.body.source === undefined || value.body.source === 'board-archive-import')
  && typeof value.body.mutationId === 'string' && value.body.mutationId.length > 0
  && Number.isSafeInteger(value.body.baseRevision) && value.body.baseRevision >= 0
  && isObject(value.body.boardRevisions) && Object.values<any>(value.body.boardRevisions).every((revision: any) => Number.isSafeInteger(revision) && revision >= 0)
  && validOperations(value.body.operations) && value.body.operations.length > 0
  && validDurableRequestMarker(value, boards)
  && (!value.body.operations.some((operation: any) => [NOTE_CONVERT_TYPE_OPERATION, 'labels.createAndAssign', 'board.background', 'board.template', 'board.applyTemplate', 'table.paste'].includes(operation.type))
    || (value.kind === 'edit' && value.body.operations.length === 1));
const validDurablePositionOnly = (value: any) => value.durablePositionOnly === undefined || (value.durablePositionOnly === true
  && value.kind === 'edit' && value.body.operations.every((operation: any) => (
    operation.type === 'item.translate' ? isItemTranslateOperation(operation) : isPositionPatchOperation(operation)
  )));
const validDeferredPosition = (position: any) => hasOnlyKeys(position, ['id', 'expectedX', 'expectedY', 'x', 'y'])
  && validId(position.id)
  && [position.expectedX, position.expectedY, position.x, position.y].every(Number.isFinite)
  && (position.x !== position.expectedX || position.y !== position.expectedY);
const validDeferredPositionFollowup = (value: any) => {
  const followup = value.deferredPositionFollowup;
  if (followup === undefined) return true;
  return value.kind === 'edit'
    && !value.cloneManifestPending && CLONE_SOURCE_FIELDS.every(field => value[field] === undefined)
    && hasOnlyKeys(followup, ['rootBoardId', 'sourceMutationId', 'sealed', 'positions'])
    && validId(followup.rootBoardId)
    && typeof followup.sourceMutationId === 'string'
    && followup.sourceMutationId === value.body.mutationId
    && typeof followup.sealed === 'boolean'
    && Array.isArray(followup.positions)
    && followup.positions.length > 0
    && followup.positions.length <= MAX_OPERATIONS
    && followup.positions.every(validDeferredPosition)
    && new Set<any>(followup.positions.map((position: any) => position.id)).size === followup.positions.length;
};
const validPositionFollowupHeader = (followup: any) => hasOnlyKeys(followup, ['sourceMutationId', 'sourceRootRevision'])
  && typeof followup.sourceMutationId === 'string'
  && followup.sourceMutationId.length > 0 && followup.sourceMutationId.length <= 200
  && /^[\x21-\x7e]+$/.test(followup.sourceMutationId)
  && Number.isSafeInteger(followup.sourceRootRevision)
  && followup.sourceRootRevision >= 0;
const validPositionFollowup = (value: any) => {
  const followup = value.positionFollowup;
  if (followup === undefined) return true;
  const operations = value.body.operations;
  return value.kind === 'edit'
    && validPositionFollowupHeader(followup)
    && value.body.baseRevision === followup.sourceRootRevision
    && operations.length > 0
    && Object.keys(value.body.boardRevisions).length === 1
    && value.body.boardRevisions[operations[0]?.boardId] === followup.sourceRootRevision
    && operations.every((operation: any) => operation.boardId === operations[0]?.boardId
      && (operation.type === 'item.patch' ? isPositionPatchOperation(operation) : isItemTranslateOperation(operation)));
};
const validFlightCloneEntries = (entries: any, validEntry: (entry: any) => boolean) => entries === undefined
  || (Array.isArray(entries) && entries.length > 0
    && entries.every((entry: any) => isObject(entry) && Object.keys(entry).length === 3
      && typeof entry.boardKey === 'string' && entry.boardKey.length > 0 && validId(entry.itemId)
      && validEntry(entry)));
const validFlightLabelCloneSources = (value: any, boards: any) => value.labelCloneSources === undefined
  || (validFlightCloneEntries(value.labelCloneSources,
    entry => entry.itemId !== entry.source?.itemId && isValidLabelCloneSource(entry.source))
    && validCrossOwnerLabelCopies(value.labelCloneSources,
      (key: any) => boards.find(([boardKey]: any) => boardKey === key)?.[1], (key: any) => value.captured[key]));
const validFlightCloneSources = (value: any, boards: any) => (value.cloneManifestPending === undefined || typeof value.cloneManifestPending === 'boolean')
  && validFlightCloneEntries(value.cloneSources, entry => isValidBoardCloneSource(entry.source))
  && validFlightCloneEntries(value.commentCloneSources, entry => isValidCommentCloneSource(entry.source))
  && validFlightLabelCloneSources(value, boards)
  && validFlightCloneEntries(value.mentionCloneSources, entry => isValidMentionCloneSource(entry.source))
  && validFlightCloneEntries(value.taskAssignmentCloneSources, entry => isValidTaskAssignmentCloneSource(entry.source))
  && validFlightCloneEntries(value.todoSharedCloneSources, entry => (
    isValidTodoSharedCloneSource(entry.source, boards.find(([key]: any) => key === entry.boardKey)?.[1]?.payload?.ownerUserId)
    && entry.source.tasks.every((task: any) => task.sourceTaskId !== task.targetTaskId)));
const validCloneManifestState = (value: any) => (value.cloneManifestPending
  ? (CLONE_SOURCE_FIELDS.some(field => value[field]?.length > 0)
    && !value.body.operations.some((operation: any) => ['boards.clone', 'comments.clone', 'labels.clone', 'mentions.clone', 'tasks.cloneAssignments', 'tasks.pasteCutAssignments', 'todos.cloneShared'].includes(operation.type)))
  : CLONE_SOURCE_FIELDS.every(field => value[field] === undefined));
const validOperationFlight = (value: any, boards: any) => ['edit', 'undo', 'redo'].includes(value.kind)
  && !Object.hasOwn(value, 'quickNoteSourceId')
  && validFlightBody(value, boards)
  && validDurablePositionOnly(value)
  && validDeferredPositionFollowup(value)
  && validPositionFollowup(value)
  && (!value.body.operations.some((operation: any) => operation.type === 'mutation.undoGroup')
    || value.kind === 'undo' || value.kind === 'redo')
  && validFlightCloneSources(value, boards)
  && validCloneManifestState(value);
const validQuickNoteTransferBody = (body: any) => hasOnlyKeys(body, ['sourceRevision', 'targetBoardId', 'baseRevision', 'mutationId', 'x', 'y', 'section'])
  && Number.isSafeInteger(body.sourceRevision) && body.sourceRevision >= 1
  && validId(body.targetBoardId)
  && Number.isSafeInteger(body.baseRevision) && body.baseRevision >= 0
  && typeof body.mutationId === 'string' && body.mutationId.length > 0
  && Number.isFinite(body.x) && Number.isFinite(body.y)
  && hasValidItemSection({ id: 'quick-note-transfer', type: 'note', x: body.x, y: body.y,
    section: body.section, data: {} });
const validQuickNoteTransferFlight = (value: any) => value.kind === 'quick-note-transfer'
  && hasOnlyKeys(value, ['root', 'kind', 'captured', 'accessGenerations', 'body', 'quickNoteSourceId'])
  && validId(value.quickNoteSourceId)
  && validQuickNoteTransferBody(value.body)
  && Object.keys(value.captured).length === 1 && Object.keys(value.accessGenerations).length === 1
  && Object.hasOwn(value.accessGenerations, value.root);
const validFlight = (value: any, boards: any) => value === null || (validFlightHeader(value)
  && (validOperationFlight(value, boards) || validQuickNoteTransferFlight(value)));
const validHistoryRevisions = (entry: any) => (entry.boardRevisions === undefined || isObject(entry.boardRevisions)
    && Object.entries<any>(entry.boardRevisions).every(([id, revision]) => entry.boardIds.includes(id)
      && Number.isSafeInteger(revision) && revision >= 0));
const validHistoryFollowup = (entry: any) => (entry.positionFollowupRevision === undefined
    || (Number.isSafeInteger(entry.positionFollowupRevision) && entry.positionFollowupRevision >= 0
      && isObject(entry.boardRevisions) && Object.keys(entry.boardRevisions).length === entry.boardIds.length
      && entry.boardIds.every((id: any) => Object.hasOwn(entry.boardRevisions, id))
      && Array.isArray(entry.inverseOperations) && entry.inverseOperations.length === 1
      && ['mutation.undo', 'mutation.undoGroup'].includes(entry.inverseOperations[0]?.type)
      && !Object.hasOwn(entry.inverseOperations[0], 'quickNoteEffects')
      && (entry.inverseOperations[0]?.type === 'mutation.undo'
        ? entry.inverseOperations[0].targetMutationId === entry.mutationId
        : isValidMutationUndoGroup(entry.inverseOperations[0])
          && entry.inverseOperations[0].targetMutationIds.at(-1) === entry.mutationId)));
const validCompactHistory = (value: any) => Array.isArray(value) && value.every(entry => isObject(entry)
  && Object.keys(entry).length >= 4 && Object.keys(entry).length <= 6
  && ['root', 'mutationId', 'boardIds', 'inverseOperations'].every(key => Object.prototype.hasOwnProperty.call(entry, key))
  && Object.keys(entry).every(key => ['root', 'mutationId', 'boardIds', 'inverseOperations', 'boardRevisions', 'positionFollowupRevision'].includes(key))
  && typeof entry.root === 'string'
  && typeof entry.mutationId === 'string' && entry.mutationId.length > 0
  && Array.isArray(entry.boardIds)
  && entry.boardIds.every((id: any) => typeof id === 'string' && id.length > 0)
  && new Set<any>(entry.boardIds).size === entry.boardIds.length
  && validHistoryRevisions(entry)
  && validHistoryFollowup(entry)
  && validOperations(entry.inverseOperations));

/** Keep only the data that a later undo or redo needs from an accepted result. */
export const compactHistory = (root: any, result: any) => ({
  root,
  mutationId: result.mutationId,
  boardIds: [...new Set<any>((result.boards || []).map((board: any) => board.boardId))],
  boardRevisions: Object.fromEntries((result.boards || [])
    .filter((board: any) => typeof board?.boardId === 'string' && Number.isSafeInteger(board.revision) && board.revision >= 0)
    .map((board: any) => [board.boardId, board.revision])),
  inverseOperations: structuredClone(result.inverseOperations || [])
});

/** Drop undo/redo entries that predate a board's permanent history floor. */
export const pruneHistoryForFloors = (past: any, future: any, floors: any) => {
  const survives = (entry: any) => !entry.boardIds.some((boardId: any) => {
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
function validateRecoveryShape(value: any) {
  if (!isObject(value)) return 'Saved recovery data has an invalid format.';
  if (value.version !== RECOVERY_VERSION) return 'Saved recovery data uses an unsupported version.';
  if (!hasOnlyKeys(value, ['version', 'protocolVersion', 'boards', 'flight', 'status', 'error', 'past', 'future'], ['protocolBlocked'])) {
    return 'Saved recovery data has an invalid format.';
  }
  if (!Array.isArray(value.boards) || !value.boards.every((entry: any) => Array.isArray(entry) && entry.length === 2
    && typeof entry[0] === 'string' && validBoard(entry[1]))) return 'Saved recovery data has invalid board entries.';
  if (value.boards.some(([id, board]: any) => id !== (board.shared ? `shared:${board.stableId}` : board.stableId)
      || board.requestId !== board.stableId || board.payload.boardId !== board.stableId)) {
    return 'Saved recovery data has inconsistent board identities.';
  }
  if (new Set<any>(value.boards.map(([id]: any) => id)).size !== value.boards.length) return 'Saved recovery data has duplicate board entries.';
  const boardIdentities = value.boards.map(([, board]: any) => `${board.shared ? 'shared' : 'owner'}\u0000${board.stableId}`);
  if (new Set<any>(boardIdentities).size !== boardIdentities.length) return 'Saved recovery data has duplicate board identities.';
  if (!validFlight(value.flight, value.boards) || !validCompactHistory(value.past) || !validCompactHistory(value.future)) {
    return 'Saved recovery data has invalid pending changes or history.';
  }
  return null;
}

function validateSavedSharedTodos(boardKey: string, board: any) {
  for (const [itemId, source] of Object.entries<any>(board.todoSharedCloneSources || {})) {
    const target = findTodoItem(board.desired, itemId);
    if (!target || findTodoItem(board.baseline, itemId)
        || !isValidTodoSharedCloneSource(source, board.payload?.ownerUserId)
        || !isSafeCrossOwnerTodoCopyItem(target)
        || source.tasks.length !== target.data.tasks.length) {
      return `Saved To-do copies on ${boardKey} are invalid.`;
    }
  }
  return null;
}

function validateSavedTodoCopies(boardKey: string, board: any) {
  const desiredTodos = collectTodoTaskIds(board.desired);
  const baselineTodos = collectTodoTaskIds(board.baseline);
  for (const [itemId, source] of Object.entries<any>(board.taskAssignmentCloneSources || {})) {
    const tasks = desiredTodos.get(itemId);
    if (!tasks || baselineTodos.has(itemId) || !isValidTaskAssignmentCloneSource(source, board.payload?.ownerUserId)
        || source.tasks.some((task: any) => !tasks.has(task.targetTaskId))) {
      return `Saved task assignment copies on ${boardKey} are invalid.`;
    }
  }
  return validateSavedSharedTodos(boardKey, board);
}

function validateSavedCloneSources(savedBoards: Map<any, any>) {
  for (const [boardKey, board] of savedBoards) {
    const hasInvalidClone = (field: string, targetIds: (items: any) => Set<any>,
      validSource: (source: any, itemId: string) => boolean) => {
      const desired = targetIds(board.desired);
      const baseline = targetIds(board.baseline);
      return Object.entries(board[field] || {}).some(([id, source]) =>
        !desired.has(id) || baseline.has(id) || !validSource(source, id));
    };
    if (hasInvalidClone('commentCloneSources', collectNonemptyCommentIds,
      source => isValidCommentCloneSource(source, board.payload?.ownerUserId))) {
      return `Saved comment copies on ${boardKey} are invalid.`;
    }
    if (hasInvalidClone('labelCloneSources', collectLabelCloneTargetIds, (source, id) =>
      isValidLabelCloneSourceForDestination(source, board.payload?.ownerUserId)
      && (source.ownerUserId === board.payload?.ownerUserId
        || (source.namespace === 'shared' && isSafeCrossOwnerLabelCopyItem(findLabeledItem(board.desired, id)))))) {
      return `Saved Link label copies on ${boardKey} are invalid.`;
    }
    if (hasInvalidClone('mentionCloneSources', collectMentionCloneIds,
      source => isValidMentionCloneSource(source, board.payload?.ownerUserId))) {
      return `Saved mention copies on ${boardKey} are invalid.`;
    }
    const todoError = validateSavedTodoCopies(boardKey, board);
    if (todoError) return todoError;
  }
  return null;
}

function hasInvalidSavedOperation(flight: any, rootBoard: any, savedBoards: Map<any, any>, operations: any[]) {
  const capturedBoard = (id: any, rootBoard: any) => Object.entries<any>(flight.captured).map(([key, items]) => ({
    key, items, board: savedBoards.get(key)
  })).find(entry => entry.board?.shared === rootBoard?.shared
    && (entry.key === id || entry.board.requestId === id || entry.board.stableId === id));
  const templateDestinationInvalid = (operation: any, destination: any) => (
    !destination || !Array.isArray(destination.items) || destination.items.length !== 0
    || !rootBoard?.payload || rootBoard.payload.kind !== 'board'
    || (rootBoard.payload.containerMode || 'board') !== 'board'
    || typeof rootBoard.payload.ownerUserId !== 'string' || rootBoard.payload.isTemplate === true
    || rootBoard.payload.revision !== flight.body.baseRevision
    || operation.templateBoardId === rootBoard.stableId
  );
  const templateSourceInvalid = (operation: any, source: any) => {
    const sourcePayload = source?.board?.payload;
    const sourceRevision = operation.sourceRevisions[operation.templateBoardId];
    return !source || !Array.isArray(source.items)
      || source.board?.stableId !== operation.templateBoardId
      || source.board?.revision !== sourceRevision
      || JSON.stringify(source.items) !== JSON.stringify(source.board.baseline)
      || flight.body.boardRevisions?.[operation.templateBoardId] !== sourceRevision
      || invalidTemplateSourcePayload(sourcePayload, sourceRevision);
  };
  const invalidTemplateSourcePayload = (payload: any, revision: number) => (
    payload?.revision !== revision || payload?.ownerUserId !== rootBoard.payload.ownerUserId
    || payload?.kind !== 'board' || (payload?.containerMode || 'board') !== 'board' || payload?.isTemplate !== true
  );
  const invalidTemplateStatus = (operation: any) => {
    const targetId = operation.boardId || rootBoard?.stableId;
    const target = targetId && capturedBoard(targetId, rootBoard);
    const targetBoardId = target?.board?.stableId;
    const expectedRevision = targetBoardId === rootBoard?.stableId
      ? flight.body.baseRevision : flight.body.boardRevisions?.[targetBoardId];
    return !target || operation.expectedBoardRevision !== expectedRevision
      || invalidTemplateTargetPayload(target.board?.payload);
  };
  const invalidTemplateTargetPayload = (payload: any) => (
    !payload || typeof rootBoard?.payload?.ownerUserId !== 'string'
    || payload.ownerUserId !== rootBoard.payload.ownerUserId
    || payload.accessRole !== 'owner' || payload.readOnly === true || payload.trashed === true
    || payload.kind !== 'board' || (payload.containerMode || 'board') !== 'board'
  );
  const invalidTemplateApplication = (operation: any) => {
    const destination = rootBoard && capturedBoard(rootBoard.stableId, rootBoard);
    const source = capturedBoard(operation.templateBoardId, rootBoard);
    return templateDestinationInvalid(operation, destination) || templateSourceInvalid(operation, source);
  };
  const invalidNoteSync = (operation: any) => {
    const source = capturedBoard(operation.source.boardId, rootBoard);
    const target = capturedBoard(operation.target.boardId, rootBoard);
    const sourcePlacement = source && findNotePlacement(source.items, operation.source.itemId);
    const targetPlacement = target && findNotePlacement(target.items, operation.target.itemId);
    return !sourcePlacement || !targetPlacement
      || sourcePlacement.containerId !== (operation.source.containerId || null)
      || targetPlacement.containerId !== (operation.target.containerId || null)
      || sourcePlacement.item.type !== targetPlacement.item.type;
  };
  const invalidSharedNotePatch = (operation: any) => {
    const target = capturedBoard(operation.boardId, rootBoard);
    const placement = target && findNotePlacement(target.items, operation.id);
    return !placement || placement.containerId !== (operation.containerId || null)
      || placement.item.data?.syncedNote?.revision !== operation.expectedGroupRevision
      || (Object.hasOwn(operation.changes, 'title') && placement.item.type !== 'document');
  };
  const invalidNoteConversion = (operation: any) => {
    const target: any = capturedBoard(operation.boardId, rootBoard);
    const placement = target && findNotePlacement(target.items, operation.id);
    const parent = placement?.containerId
      ? target.items.find((item: any) => item.id === placement.containerId) : placement?.item;
    const syncedNote = placement?.item.data?.syncedNote;
    return !placement || placement.containerId !== (operation.containerId || null)
      || !parent || parent.revision !== operation.expectedItemRevision
      || placement.item.type === operation.targetType
      || operation.expectedGroupRevision !== (syncedNote ? syncedNote.revision : undefined);
  };
  const invalidLabelAssignment = (operation: any) => {
    if (operation.boardId !== rootBoard?.stableId) return true;
    const capturedItems = flight.captured[flight.root];
    const placements = new Map<any, any>([...walkBoardItemTree(capturedItems)]
      .filter(entry => entry.kind !== 'attached-comment')
      .map(entry => [`${entry.containerId || ''}\u0000${entry.item.id}`, entry.item]));
    return operation.targets.some((targetRef: any) =>
      !isLabelableItemType(placements.get(`${targetRef.containerId || ''}\u0000${targetRef.itemId}`)));
  };
  return operations.some(operation => {
    switch (operation.type) {
      case 'board.background': {
        return operation.boardId !== rootBoard?.stableId
          || operation.expectedBoardRevision !== flight.body.baseRevision;
      }
      case 'board.template': return invalidTemplateStatus(operation);
      case 'board.applyTemplate': return invalidTemplateApplication(operation);
      case 'note.sync': return invalidNoteSync(operation);
      case 'note.sharedPatch': return invalidSharedNotePatch(operation);
      case NOTE_CONVERT_TYPE_OPERATION: return invalidNoteConversion(operation);
      case 'labels.createAndAssign': return invalidLabelAssignment(operation);
      default: return false;
    }
  });
}

function savedBoardKey(board: any) {
  return board.shared ? `shared:${board.stableId}` : board.stableId;
}

function validateSavedDeferredPositions(flight: any, rootBoard: any) {
  const deferredPositionFollowup = flight.deferredPositionFollowup;
  if (deferredPositionFollowup) {
    const captured = flight.captured[flight.root];
    const capturedById = new Map<any, any>(captured.map((item: any) => [item.id, item]));
    if (!rootBoard || flight.root !== savedBoardKey(rootBoard)
        || deferredPositionFollowup.rootBoardId !== rootBoard.stableId
        || deferredPositionFollowup.sourceMutationId !== flight.body.mutationId
        || flight.kind !== 'edit' || flight.cloneManifestPending
        || flight.cloneSources || flight.commentCloneSources || flight.labelCloneSources
        || flight.body.operations.some((operation: any) => [COLUMN_CONVERSION_OPERATION, 'boards.clone', 'comments.clone', 'labels.clone', 'labels.createAndAssign'].includes(operation.type))
        || flight.body.boardRevisions[rootBoard.stableId] === undefined
        || !flight.body.operations.some((operation: any) => operation.boardId === rootBoard.stableId)
        || deferredPositionFollowup.positions.some((position: any) => {
          const item = capturedById.get(position.id);
          if (!item || item.x !== position.expectedX || item.y !== position.expectedY
              || itemSection(item) !== 'canvas' || item.data?.locked === true
              || (item.revision !== undefined && (!Number.isSafeInteger(item.revision) || item.revision < 0))) return true;
          if (item.type !== 'arrow') return false;
          return !translateItemPosition({ ...item, section: itemSection(item) },
            position.x - position.expectedX, position.y - position.expectedY);
        })) {
      return 'Saved deferred position changes are invalid.';
    }
  }
  return null;
}

function validatePositionFollowupHistory(value: any, rootBoard: any, operations: any[]) {
  const matchingSources = value.flight.positionFollowup
    ? value.past.filter((entry: any) => entry.mutationId === value.flight.positionFollowup.sourceMutationId)
    : [];
  const source = matchingSources[0];
  if (!rootBoard || value.flight.root !== savedBoardKey(rootBoard)
      || value.flight.body.baseRevision !== rootBoard.revision
      || Object.keys(value.flight.body.boardRevisions).length !== 1
      || value.flight.body.boardRevisions[rootBoard.stableId] !== rootBoard.revision
      || operations.some((operation: any) => operation.boardId !== rootBoard.stableId)
      || (value.flight.positionFollowup && (rootBoard.revision !== value.flight.positionFollowup.sourceRootRevision
        || matchingSources.length > 1
        || (source && (value.past.at(-1) !== source || source.root !== value.flight.root
          || source.positionFollowupRevision !== value.flight.positionFollowup.sourceRootRevision))))) {
    return 'Saved position follow-up has no matching source history.';
  }
  return null;
}

function applyExpectedPosition(operation: any, before: any, expectedItem: any) {
  if (operation.type === 'item.translate') {
    if (before.type !== 'arrow' || !isItemTranslateOperation(operation)) {
      return 'Saved position follow-up has an invalid arrow translation.';
    }
    const translated = translateItemPosition({ ...before, section: itemSection(before) }, operation.dx, operation.dy);
    if (!translated) return 'Saved position follow-up has an invalid arrow translation.';
    expectedItem.x = translated.x;
    expectedItem.y = translated.y;
    expectedItem.data = translated.data;
  } else {
    if (operation.type !== 'item.patch' || !isObject(operation.changes)
        || Object.keys(operation.changes).length === 0
        || Object.keys(operation.changes).some(key => key !== 'x' && key !== 'y')
        || Object.values<any>(operation.changes).some(value => !Number.isFinite(value))) {
      return 'Saved position follow-up has an invalid item position.';
    }
    if (Object.hasOwn(operation.changes, 'x')) expectedItem.x = operation.changes.x;
    if (Object.hasOwn(operation.changes, 'y')) expectedItem.y = operation.changes.y;
  }
  return null;
}

function doesPositionMatch(operation: any, rootBoard: any, before: any, after: any, operatedIds: Set<any>) {
  return !(!before || !after || operatedIds.has(operation.itemId)
        || itemSection(before) !== 'canvas'
        || before.data?.locked === true || operation.boardId !== rootBoard.stableId
        || !Number.isSafeInteger(operation.expectedItemRevision) || operation.expectedItemRevision < 0
        || operation.expectedItemRevision !== before.revision);
}

function validateCapturedPositions(value: any, rootBoard: any, operations: any[]) {
  const captured = value.flight.captured[value.flight.root];
  const baseline = rootBoard.baseline;
  const baselineById = new Map<any, any>(baseline.map((item: any) => [item.id, item]));
  const byId = new Map<any, any>(captured.map((item: any) => [item.id, item]));
  if (Object.keys(value.flight.captured).length !== 1
      || captured.length !== baseline.length
      || captured.some((item: any, index: any) => item.id !== baseline[index]?.id)) {
    return 'Saved position follow-up contains unrelated captured changes.';
  }
  const operatedIds = new Set<any>();
  const expected = baseline.map((item: any) => structuredClone(item));
  const expectedById = new Map<any, any>(expected.map((item: any) => [item.id, item]));
  for (const operation of operations) {
    const before = baselineById.get(operation.itemId);
    const after = byId.get(operation.itemId);
    const expectedItem = expectedById.get(operation.itemId);
    if (!doesPositionMatch(operation, rootBoard, before, after, operatedIds)) {
      return 'Saved position follow-up does not match its captured item positions.';
    }
    const positionError = applyExpectedPosition(operation, before, expectedItem);
    if (positionError) return positionError;
    if (JSON.stringify(expectedItem) !== JSON.stringify(after)) {
      return 'Saved position follow-up does not match its captured item positions.';
    }
    operatedIds.add(operation.itemId);
  }
  if (expected.some((item: any, index: any) => JSON.stringify(item) !== JSON.stringify(captured[index]))) {
    return 'Saved position follow-up contains unrelated captured changes.';
  }
  return null;
}

function validateSavedPositionFollowup(value: any, rootBoard: any, operations: any[]) {
  if (!value.flight.positionFollowup && !value.flight.durablePositionOnly) return null;
  return validatePositionFollowupHistory(value, rootBoard, operations)
    || validateCapturedPositions(value, rootBoard, operations);
}

const cloneTargetKey = (boardKey: string, itemId: string) => `${boardKey}\u0000${itemId}`;

function hasInvalidPendingCloneSources(flight: any, savedBoards: Map<any, any>) {
  const hasInvalidClone = (field: string, sameSource: (saved: any, sent: any) => boolean, targetIds: (items: any) => Set<any>) =>
    (flight[field] || []).some((entry: any) => {
      const destination = savedBoards.get(entry.boardKey);
      return !destination || !sameSource(destination[field]?.[entry.itemId], entry.source)
        || !Object.hasOwn(flight.captured, entry.boardKey)
        || !targetIds(destination.desired).has(entry.itemId)
        || targetIds(destination.baseline).has(entry.itemId)
        || !targetIds(flight.captured[entry.boardKey]).has(entry.itemId);
    });
  const invalidTaskAssignments = () => (flight.taskAssignmentCloneSources || []).some((entry: any) => {
    const destination = savedBoards.get(entry.boardKey);
    const desiredTasks = destination && collectTodoTaskIds(destination.desired).get(entry.itemId);
    const capturedTasks = collectTodoTaskIds(flight.captured[entry.boardKey]).get(entry.itemId);
    const baselineTasks = destination && collectTodoTaskIds(destination.baseline).get(entry.itemId);
    return !destination
      || !sameTaskAssignmentCloneSource(destination.taskAssignmentCloneSources?.[entry.itemId], entry.source)
      || !Object.hasOwn(flight.captured, entry.boardKey)
      || !isValidTaskAssignmentCloneSource(entry.source, destination.payload?.ownerUserId)
      || !desiredTasks || baselineTasks
      || entry.source.tasks.some((task: any) => !desiredTasks.has(task.targetTaskId) || !capturedTasks?.has(task.targetTaskId));
  });
  const invalidSharedTodos = () => (flight.todoSharedCloneSources || []).some((entry: any) => {
    const destination = savedBoards.get(entry.boardKey);
    const desired = destination && findTodoItem(destination.desired, entry.itemId);
    const captured = findTodoItem(flight.captured[entry.boardKey], entry.itemId);
    return !destination
      || !sameTodoSharedCloneSource(destination.todoSharedCloneSources?.[entry.itemId], entry.source)
      || !Object.hasOwn(flight.captured, entry.boardKey)
      || !desired || !captured || findTodoItem(destination.baseline, entry.itemId)
      || !isSafeCrossOwnerTodoCopyItem(desired) || !isSafeCrossOwnerTodoCopyItem(captured)
      || entry.source.tasks.length !== desired.data.tasks.length;
  });
  return hasInvalidClone('commentCloneSources', sameCommentCloneSource, collectNonemptyCommentIds)
    || hasInvalidClone('labelCloneSources', sameLabelCloneSource, collectLabelCloneTargetIds)
    || hasInvalidClone('mentionCloneSources', sameMentionCloneSource, collectMentionCloneIds)
    || invalidTaskAssignments()
    || invalidSharedTodos()
    || hasInvalidClone('cloneSources', sameBoardCloneSource, collectBoardCardIds);
}

function hasUnaccountedCloneTargets(flight: any, savedBoards: Map<any, any>, operations: any[]) {
  const completedIds = (type: string, field: string) => new Set<any>(operations
    .filter(operation => operation.type === type)
    .flatMap(operation => operation.sources.map((source: any) => source[field])));
  const completedBoardItems = (types: string[], entries: string, field: string) => new Set<any>(operations
    .filter(operation => types.includes(operation.type))
    .flatMap(operation => {
      const board = [...savedBoards].find(([, candidate]) => candidate.stableId === operation.boardId);
      return board ? operation[entries].map((entry: any) => cloneTargetKey(board[0], entry[field])) : [];
    }));
  const pendingIds = (field: string) => (flight[field] || []).map((entry: any) => cloneTargetKey(entry.boardKey, entry.itemId));
  const pendingBoards = new Set<any>(pendingIds('cloneSources'));
  const pendingComments = pendingIds('commentCloneSources');
  const pendingLabels = pendingIds('labelCloneSources');
  const pendingMentions = pendingIds('mentionCloneSources');
  const pendingAssignments = pendingIds('taskAssignmentCloneSources');
  const pendingTodos = pendingIds('todoSharedCloneSources');
  const completedBoards = completedIds('boards.clone', 'newBoardId');
  const completedComments = completedIds('comments.clone', 'newThreadId');
  const completedLabels = completedIds('labels.clone', 'newItemId');
  const completedMentions = completedIds('mentions.clone', 'targetItemId');
  const completedAssignments = completedBoardItems(['tasks.cloneAssignments', 'tasks.pasteCutAssignments'], 'targets', 'targetItemId');
  const completedTodos = completedBoardItems(['todos.cloneShared'], 'sources', 'newItemId');
  const pendingCommentSet = new Set<any>(pendingComments);
  const pendingLabelSet = new Set<any>(pendingLabels);
  const pendingMentionSet = new Set<any>(pendingMentions);
  const pendingAssignmentSet = new Set<any>(pendingAssignments);
  const pendingTodoSet = new Set<any>(pendingTodos);
  if (pendingCommentSet.size !== pendingComments.length || pendingLabelSet.size !== pendingLabels.length
      || pendingAssignmentSet.size !== pendingAssignments.length || pendingTodoSet.size !== pendingTodos.length
      || pendingMentionSet.size !== pendingMentions.length) return true;
  if (hasInvalidPendingCloneSources(flight, savedBoards)) return true;

  return [...savedBoards].some(([boardKey, board]) => {
    if (!Object.hasOwn(flight.captured, boardKey)) return false;
    const captured = flight.captured[boardKey];
    const missingTarget = (field: string, pending: Set<any>, completed: Set<any>,
      hasTarget: (items: any, id: string) => unknown, boardScoped = false) =>
      Object.keys(board[field] || {}).some(id => hasTarget(captured, id) && !hasTarget(board.baseline, id)
        && !pending.has(cloneTargetKey(boardKey, id)) && !completed.has(boardScoped ? cloneTargetKey(boardKey, id) : id));
    return missingTarget('cloneSources', pendingBoards, completedBoards, (items, id) => collectBoardCardIds(items).has(id))
      || missingTarget('commentCloneSources', pendingCommentSet, completedComments, (items, id) => collectNonemptyCommentIds(items).has(id))
      || missingTarget('labelCloneSources', pendingLabelSet, completedLabels, (items, id) => collectLabelCloneTargetIds(items).has(id))
      || missingTarget('mentionCloneSources', pendingMentionSet, completedMentions, (items, id) => collectMentionCloneIds(items).has(id))
      || missingTarget('taskAssignmentCloneSources', pendingAssignmentSet, completedAssignments, (items, id) => collectTodoTaskIds(items).has(id), true)
      || missingTarget('todoSharedCloneSources', pendingTodoSet, completedTodos, findTodoItem, true);
  });
}

function identifiesSavedBoard(boards: any[], id: string, shared: boolean) {
  return boards.some(([key, board]) => board.shared === shared
    && (key === id || board.requestId === id || board.stableId === id));
}

function hasInvalidSavedFlightReferences(value: any, savedBoards: Map<any, any>, rootBoard: any, operations: any[], invalidOperation: boolean) {
  const identifiesRestoreBoard = (id: any, rootBoard: any, restoreOperation: any, captured: any) => {
    if (identifiesSavedBoard(value.boards, id, rootBoard.shared)) return true;
    if (!restoreOperation || restoreOperation.destination.boardId !== id
        || typeof rootBoard.payload?.ownerUserId !== 'string') return false;
    return Object.keys(captured).some(key => {
      const board = savedBoards.get(key);
      return board?.stableId === id && board.payload?.ownerUserId === rootBoard.payload.ownerUserId;
    });
  };
  const restoreOperation = operations.find((operation: any) => operation.type === 'item.restoreTo');
  const undoGroup = operations.find((operation: any) => operation.type === 'mutation.undoGroup');
  const restoreDestinationCaptured = restoreOperation && Object.keys(value.flight.captured).some(key => {
    const board = savedBoards.get(key);
    return board?.stableId === restoreOperation.destination.boardId
      && board.payload?.ownerUserId === rootBoard?.payload?.ownerUserId;
  });
  const invalidTransferRoot = () => value.flight.kind === 'quick-note-transfer' && (!rootBoard
    || Object.keys(value.flight.captured).length !== 1
    || Object.keys(value.flight.accessGenerations).length !== 1
    || !Object.hasOwn(value.flight.captured, value.flight.root)
    || !Object.hasOwn(value.flight.accessGenerations, value.flight.root)
    || value.flight.body.targetBoardId !== rootBoard.stableId
    || value.flight.body.baseRevision > Math.max(rootBoard.revision, rootBoard.remotePayload?.revision || 0)
    || typeof rootBoard.epoch !== 'string' || !value.flight.body.mutationId.startsWith(`${rootBoard.epoch}:`)
    || value.flight.body.mutationId.length <= rootBoard.epoch.length + 1);
  return !rootBoard || Object.keys(value.flight.captured).some(id => !savedBoards.has(id))
    || Object.keys(value.flight.accessGenerations).some(id => !savedBoards.has(id))
    || invalidTransferRoot()
    || invalidOperation
    || (undoGroup && undoGroup.targetBoardId !== rootBoard.stableId)
    || Object.keys(value.flight.body.boardRevisions || {}).some(id => !identifiesRestoreBoard(id, rootBoard, restoreOperation, value.flight.captured))
    || (restoreOperation && (!restoreDestinationCaptured
      || !identifiesRestoreBoard(restoreOperation.destination.boardId, rootBoard, restoreOperation, value.flight.captured)));
}

function validateSavedFlight(value: any, savedBoards: Map<any, any>) {
  if (!value.flight) return null;
  const rootBoard = savedBoards.get(value.flight.root);
  const operations = Array.isArray(value.flight.body.operations) ? value.flight.body.operations : [];
  const invalidOperation = hasInvalidSavedOperation(value.flight, rootBoard, savedBoards, operations);
  const positionError = validateSavedDeferredPositions(value.flight, rootBoard)
    || validateSavedPositionFollowup(value, rootBoard, operations);
  if (positionError) return positionError;
  if (hasInvalidSavedFlightReferences(value, savedBoards, rootBoard, operations, invalidOperation)
      || hasUnaccountedCloneTargets(value.flight, savedBoards, operations)) {
    return 'Saved pending changes refer to missing boards.';
  }
  return null;
}

function validateSavedHistory(value: any, savedBoards: Map<any, any>) {
  for (const history of [...(value.past || []), ...(value.future || [])]) {
    const rootBoard = savedBoards.get(history.root);
    const undoGroup = history.inverseOperations.find((operation: any) => operation.type === 'mutation.undoGroup');
    const sameOwnerBoard = (id: any) => typeof rootBoard?.payload?.ownerUserId === 'string'
      && [...savedBoards.values()].some(board => board.stableId === id
        && board.payload?.ownerUserId === rootBoard.payload.ownerUserId);
    if (!rootBoard || (undoGroup && undoGroup.targetBoardId !== rootBoard.stableId)
        || (history.positionFollowupRevision !== undefined
          && (!history.boardIds.includes(rootBoard.stableId)
            || history.boardRevisions[rootBoard.stableId] > history.positionFollowupRevision
            || history.inverseOperations[0].targetBoardId !== rootBoard.stableId))
        || history.boardIds.some((id: any) => !identifiesSavedBoard(value.boards, id, rootBoard.shared) && !sameOwnerBoard(id))) {
      return 'Saved history refers to missing boards.';
    }
  }
  return null;
}

function pruneSavedHistory(value: any, savedBoards: Map<any, any>) {
  const historyFloors = new Map<any, any>();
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
}

function canReadOlderProtocol(value: any) {
  return value.protocolVersion < BOARD_OPERATION_PROTOCOL_VERSION
    && value.status === 'saved'
    && value.error === ''
    && value.protocolBlocked !== true
    && !hasPendingRecoveryEdits(value);
}

export function hasPendingRecoveryEdits(value: any) {
  return Boolean(value.flight) || !value.boards.every(([, board]: any) => JSON.stringify(board.baseline) === JSON.stringify(board.desired)
      && Object.keys(board.cloneSources || {}).length === 0
      && Object.keys(board.commentCloneSources || {}).length === 0
      && Object.keys(board.labelCloneSources || {}).length === 0
      && Object.keys(board.mentionCloneSources || {}).length === 0
      && Object.keys(board.taskAssignmentCloneSources || {}).length === 0
      && Object.keys(board.todoSharedCloneSources || {}).length === 0
      && Object.keys(board.syncedNoteCopies || {}).length === 0);
}

function readRecoveryCompatibility(value: any) {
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
  if (value.protocolVersion === BOARD_OPERATION_PROTOCOL_VERSION) return { envelope: value, error: null };
  // Protocol 24 added server-validated table.paste; protocol 25 added
  // server-validated task.assign; protocol 26 adds Note labels; protocol 27
  // adds the persisted To-do completed-task suggestion dismissal; protocol
  // 28 adds per-task assignment visibility; protocol 29 adds per-task
  // due-date visibility; protocol 30 adds server-checked assignment copy;
  // protocol 31 adds atomic full-row task cuts; protocol 32 adds source
  // content binding for individual copied task rows; protocol 33 adds
  // server-checked assignment restoration for cut-row pastes; protocol 34
  // adds revision-checked attached-thread deletion; protocol 35 adds
  // persisted duplicate sync prompt state; protocol 36 adds reversible
  // board template status; protocol 37 adds bounded shared-source copy,
  // protocol 38 permits unlabeled Notes and Documents, protocol 39 permits
  // direct Link copies, protocol 40 permits nested source cards, protocol 41
  // permits shared To-do copies with exact task assignment retention,
  // protocol 42 adds canvas detach for attached threads, and protocol 43
  // adds Unsorted placement for that detach operation.
  // The previous version remains readable.
  if (value.protocolVersion === BOARD_OPERATION_PROTOCOL_VERSION - 1) {
    return { envelope: value, error: null };
  }
  const isCleanOlderProtocol = canReadOlderProtocol(value);
  if (isCleanOlderProtocol) return { envelope: null, error: null };
  return { envelope: null, incompatible: true, error: 'Saved recovery data came from an incompatible app or server version. Download it before updating.' };
}

export const parseRecoveryEnvelope = (raw: any) => {
  if (raw === null || raw === undefined) return { envelope: null, error: null };
  let value;
  try { value = JSON.parse(raw); } catch { return { envelope: null as any, error: 'Saved recovery data is not valid JSON.' }; }
  // Older saves included the transport cache. Always use the validated body.
  if (isObject(value?.flight)) delete value.flight.serializedBody;
  const shapeError = validateRecoveryShape(value);
  if (shapeError) return { envelope: null, error: shapeError };

  const savedBoards = new Map<any, any>(value.boards);
  const recoveryError = validateSavedCloneSources(savedBoards)
    || validateSavedFlight(value, savedBoards)
    || validateSavedHistory(value, savedBoards);
  if (recoveryError) return { envelope: null, error: recoveryError };

  pruneSavedHistory(value, savedBoards);
  return readRecoveryCompatibility(value);
};
