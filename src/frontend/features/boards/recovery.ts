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
import { collectNonemptyCommentIds, isValidCommentCloneSources, isValidCommentCloneSource, sameCommentCloneSource } from '../comments/commentCloneIntents';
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
  if (type && !supportsAttachedComments(type) && Object.hasOwn(data, 'attachedComments')) return false;
  if ((type === null || supportsAttachedComments(type)) && Object.hasOwn(data, 'attachedComments')) {
    if (!Array.isArray(data.attachedComments) || data.attachedComments.length > MAX_BOARD_ITEMS
        || !data.attachedComments.every((thread: any) => isObject(thread) && validId(thread.id)
          && thread.type === 'comment' && isObject(thread.data) && !Object.hasOwn(thread, 'section')
          && (thread.taskId === undefined || ((type === null || type === 'todo') && validId(thread.taskId)
            && Array.isArray(data.tasks) && data.tasks.some((task: any) => task.id === thread.taskId)))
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
const validPayload = (value: any) => isObject(value)
  && (value.background === undefined || isValidBoardBackground(value.background))
  && (value.isTemplate === undefined || typeof value.isTemplate === 'boolean')
  && (value.kind === 'board' || value.kind === 'home')
  && (value.containerMode === undefined || value.containerMode === 'board' || (value.containerMode === 'column' && value.kind === 'board'))
  && (value.childRevisions === undefined || (isObject(value.childRevisions)
    && Object.entries<any>(value.childRevisions).every(([id, revision]) => validId(id)
      && (revision === null || (Number.isSafeInteger(revision) && revision >= 0)))))
  && (value.referenceAccessProjection === undefined || validReferenceAccessProjection(value.referenceAccessProjection))
  && typeof value.boardId === 'string' && value.boardId.length > 0
  && (value.items === undefined || validItems(value.items))
  && (value.revision === undefined || (Number.isSafeInteger(value.revision) && value.revision >= 0))
  && (value.historyFloor === undefined || (Number.isSafeInteger(value.historyFloor) && value.historyFloor >= 0));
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
      && hasOnlyKeys(source, ['boardKey', 'boardId', 'itemId', 'containerId'])
      && source.boardKey === boardKey && source.boardId === board.stableId
      && validId(source.itemId) && (source.containerId === null || validId(source.containerId))
      && sourcePlacement.containerId === source.containerId
      && sourcePlacement.item.type === target.item.type
      && (intent.expectedGroupRevision === undefined
        || (Number.isSafeInteger(intent.expectedGroupRevision) && intent.expectedGroupRevision > 0));
  });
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
  ['commentCloneSources', 'labelCloneSources', 'mentionCloneSources', 'syncedNoteCopies',
   'taskAssignmentCloneSources', 'todoSharedCloneSources', 'epoch', 'accessRole', 'remotePayload', 'accessGeneration'])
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
  && validSavedBoardLabelSources(value)
  && (value.mentionCloneSources === undefined
    || (isObject(value.mentionCloneSources) && (!Object.keys(value.mentionCloneSources).length
      || (typeof value.payload?.ownerUserId === 'string'
        && Object.values<any>(value.mentionCloneSources).every(source => isValidMentionCloneSource(source, value.payload.ownerUserId))))))
  && (value.syncedNoteCopies === undefined
    || validSyncedNoteCopies(value.syncedNoteCopies, value, value.shared ? `shared:${value.stableId}` : value.stableId))
  && (value.taskAssignmentCloneSources === undefined
    || isValidTaskAssignmentCloneSources(value.taskAssignmentCloneSources, value.payload?.ownerUserId))
  && validSavedTodoSharedCloneSources(value);
const validSyncedPlacement = (value: any) => hasOnlyKeys(value, ['boardId', 'itemId'], ['containerId'])
  && validId(value.boardId) && validId(value.itemId)
  && (value.containerId === undefined || validId(value.containerId));
const validNoteSyncOperation = (operation: any) => hasOnlyKeys(operation, ['type', 'source', 'target'], ['expectedGroupRevision'])
  && validSyncedPlacement(operation.source) && validSyncedPlacement(operation.target)
  && (operation.expectedGroupRevision === undefined
    || (Number.isSafeInteger(operation.expectedGroupRevision) && operation.expectedGroupRevision > 0));
const validNoteSharedPatchOperation = (operation: any) => hasOnlyKeys(operation,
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
const validNoteConversionOperation = (operation: any) => hasOnlyKeys(operation,
  ['type', 'boardId', 'id', 'expectedItemRevision', 'targetType'], ['containerId', 'expectedGroupRevision'])
  && operation.type === NOTE_CONVERT_TYPE_OPERATION && validId(operation.boardId) && validId(operation.id)
  && (operation.containerId === undefined || validId(operation.containerId))
  && Number.isSafeInteger(operation.expectedItemRevision) && operation.expectedItemRevision >= 0
  && ['note', 'document'].includes(operation.targetType)
  && (operation.expectedGroupRevision === undefined
    || (Number.isSafeInteger(operation.expectedGroupRevision) && operation.expectedGroupRevision > 0));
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
  && (operation.type !== 'note.sync' || validNoteSyncOperation(operation))
  && (operation.type !== 'note.sharedPatch' || validNoteSharedPatchOperation(operation))
  && (operation.type !== NOTE_CONVERT_TYPE_OPERATION || validNoteConversionOperation(operation))
  && (operation.type !== 'board.background' || isValidBoardBackgroundOperation(operation))
  && (operation.type !== 'board.template' || (hasOnlyKeys(operation,
    ['type', 'expectedBoardRevision', 'isTemplate'], ['boardId'])
    && (operation.boardId === undefined || validId(operation.boardId))
    && Number.isSafeInteger(operation.expectedBoardRevision) && operation.expectedBoardRevision >= 0
    && typeof operation.isTemplate === 'boolean'))
  && (operation.type !== 'board.applyTemplate' || (hasOnlyKeys(operation,
    ['type', 'templateBoardId', 'sourceRevisions'])
    && validId(operation.templateBoardId) && isObject(operation.sourceRevisions)
    && Object.keys(operation.sourceRevisions).length > 0
    && Object.keys(operation.sourceRevisions).length <= MAX_CLONE_SUBTREE_BOARDS
    && Object.entries<any>(operation.sourceRevisions).every(([id, revision]) => validId(id)
      && Number.isSafeInteger(revision) && revision >= 0)
    && Object.hasOwn(operation.sourceRevisions, operation.templateBoardId)))
  && (operation.type !== 'labels.createAndAssign' || validLabelCreateAndAssignOperation(operation))
  && (operation.type !== 'boards.clone' || (Array.isArray(operation.sources) && operation.sources.length > 0
    && operation.sources.every((source: any) => isObject(source) && validId(source.sourceBoardId) && validId(source.newBoardId))
    && new Set<any>(operation.sources.map((source: any) => source.newBoardId)).size === operation.sources.length
    && isObject(operation.sourceRevisions) && Object.keys(operation.sourceRevisions).length > 0
    && Object.entries<any>(operation.sourceRevisions).every(([id, revision]) => validId(id) && Number.isSafeInteger(revision) && revision >= 0)
    && operation.sources.every((source: any) => Object.hasOwn(operation.sourceRevisions, source.sourceBoardId))))
  && (operation.type !== 'comments.clone' || !validateCommentCloneOperation(operation))
  && (operation.type !== 'labels.clone' || !validateLabelCloneOperation(operation))
  && (operation.type !== 'mentions.clone' || !validateMentionCloneOperation(operation))
  && (operation.type !== 'todos.cloneShared' || !validateTodoSharedCloneOperation(operation))
  && (operation.type !== COLUMN_CONVERSION_OPERATION || !validateColumnConversion(operation))
  && (operation.type !== 'item.restoreTo' || !validateTrashRestoreOperation(operation))
  && (operation.type !== 'item.translate' || isItemTranslateOperation(operation))
  && (!operation.type.startsWith('comment.') || (operation.expectedItemRevision !== undefined && !validateCommentOperation(operation)))
  && (operation.type !== 'item.react' || !validateItemReactionOperation(operation))
  && (operation.type !== 'task.assign' || !validateTaskAssignmentOperation(operation))
  && (operation.type !== 'task.cut' || !validateTaskCutOperation(operation))
  && (operation.type !== 'tasks.cloneAssignments' || !validateTaskAssignmentCloneOperation(operation))
  && (operation.type !== 'tasks.pasteCutAssignments' || !validateTaskCutPasteOperation(operation))
  && (operation.type !== 'table.paste' || !validateTablePasteOperation(operation))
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
  if (!Array.isArray(operations) || operations.length === 0
      || !['item.patch', 'nested-card.patch'].includes(patch?.type)) return false;
  if (!isObject(patch.changes) || Object.keys(patch.changes).length !== 1
      || !Object.hasOwn(patch.changes, 'data') || !isObject(patch.changes.data)
      || !Array.isArray(patch.changes.data.tasks)
      || !operations.slice(0, -1).every(operation => operation?.type === 'comment.thread.delete')) return false;
  const captured = value.captured?.[value.root];
  const placement = findTaskHost(captured, patch.itemId, patch.cardId);
  const rootBoard = boards.find(([key]) => key === value.root)?.[1];
  if (!placement || patch.type !== (patch.cardId === undefined ? 'item.patch' : 'nested-card.patch')
      || !rootBoard || patch.boardId !== rootBoard.stableId
      || patch.expectedItemRevision !== placement.host.revision
      || placement.target.type !== 'todo' || !Array.isArray(placement.target.data?.tasks)) return false;
  const beforeIds = collectTaskIds(placement.target.data.tasks);
  const afterIds = collectTaskIds(patch.changes.data.tasks);
  const removedIds = new Set<any>([...beforeIds].filter(id => !afterIds.has(id)));
  const addedIds = [...afterIds].filter(id => !beforeIds.has(id));
  const fallback = addedIds.length === 1 && beforeIds.size === removedIds.size
    && patch.changes.data.tasks.length === 1 && patch.changes.data.tasks[0]?.id === addedIds[0]
    && hasOnlyKeys(patch.changes.data.tasks[0], ['id', 'content', 'completed', 'depth'])
    && patch.changes.data.tasks[0].completed === false && patch.changes.data.tasks[0].depth === 0
    && JSON.stringify(patch.changes.data.tasks[0].content) === JSON.stringify({
      type: 'doc', content: [{ type: 'paragraph' }]
    });
  if (removedIds.size === 0 || (addedIds.length > 0 && !fallback)) return false;
  const threadIds = new Set<any>();
  for (const operation of operations.slice(0, -1)) {
    if (operation.boardId !== patch.boardId || operation.itemId !== patch.itemId
        || (operation.cardId ?? undefined) !== (patch.cardId ?? undefined)
        || operation.expectedItemRevision !== patch.expectedItemRevision
        || !validId(operation.threadId) || threadIds.has(operation.threadId)) return false;
    threadIds.add(operation.threadId);
    const thread = (placement.target.data.attachedComments || []).find((entry: any) => entry?.id === operation.threadId);
    if (!thread || !removedIds.has(thread.taskId)) return false;
  }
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
const validOperationFlight = (value: any, boards: any) => ['edit', 'undo', 'redo'].includes(value.kind)
  && !Object.hasOwn(value, 'quickNoteSourceId')
  && hasOnlyKeys(value.body, ['mutationId', 'baseRevision', 'boardRevisions', 'operations'])
  && typeof value.body.mutationId === 'string' && value.body.mutationId.length > 0
  && Number.isSafeInteger(value.body.baseRevision) && value.body.baseRevision >= 0
  && isObject(value.body.boardRevisions) && Object.values<any>(value.body.boardRevisions).every((revision: any) => Number.isSafeInteger(revision) && revision >= 0)
  && validOperations(value.body.operations) && value.body.operations.length > 0
  && validDurableRequestMarker(value, boards)
  && (!value.body.operations.some((operation: any) => [NOTE_CONVERT_TYPE_OPERATION, 'labels.createAndAssign', 'board.background', 'board.template', 'board.applyTemplate', 'table.paste'].includes(operation.type))
    || (value.kind === 'edit' && value.body.operations.length === 1))
  && (value.durablePositionOnly === undefined || (value.durablePositionOnly === true
    && value.kind === 'edit' && value.body.operations.every((operation: any) => (
      operation.type === 'item.translate' ? isItemTranslateOperation(operation)
        : operation.type === 'item.patch' && validId(operation.itemId)
          && isObject(operation.changes) && Object.keys(operation.changes).length > 0
          && Object.keys(operation.changes).every((key): boolean => key === 'x' || key === 'y')
          && Object.values<any>(operation.changes).every(Number.isFinite)
    ))))
  && (value.deferredPositionFollowup === undefined || (value.kind === 'edit'
    && !value.cloneManifestPending && value.cloneSources === undefined && value.commentCloneSources === undefined && value.labelCloneSources === undefined && value.mentionCloneSources === undefined && value.taskAssignmentCloneSources === undefined && value.todoSharedCloneSources === undefined
    && hasOnlyKeys(value.deferredPositionFollowup, ['rootBoardId', 'sourceMutationId', 'sealed', 'positions'])
    && validId(value.deferredPositionFollowup.rootBoardId)
    && typeof value.deferredPositionFollowup.sourceMutationId === 'string'
    && value.deferredPositionFollowup.sourceMutationId === value.body.mutationId
    && typeof value.deferredPositionFollowup.sealed === 'boolean'
    && Array.isArray(value.deferredPositionFollowup.positions)
    && value.deferredPositionFollowup.positions.length > 0
    && value.deferredPositionFollowup.positions.length <= MAX_OPERATIONS
    && value.deferredPositionFollowup.positions.every((position: any) => hasOnlyKeys(position,
      ['id', 'expectedX', 'expectedY', 'x', 'y'])
      && validId(position.id)
      && [position.expectedX, position.expectedY, position.x, position.y].every(Number.isFinite)
      && (position.x !== position.expectedX || position.y !== position.expectedY))
    && new Set<any>(value.deferredPositionFollowup.positions.map((position: any) => position.id)).size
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
    && value.body.operations.every((operation: any) => operation.boardId === value.body.operations[0]?.boardId
      && (operation.type === 'item.patch'
        ? validId(operation.itemId)
          && isObject(operation.changes) && Object.keys(operation.changes).length > 0
          && Object.keys(operation.changes).every((key): boolean => key === 'x' || key === 'y')
          && Object.values<any>(operation.changes).every(Number.isFinite)
        : isItemTranslateOperation(operation)))))
  && (!value.body.operations.some((operation: any) => operation.type === 'mutation.undoGroup')
    || value.kind === 'undo' || value.kind === 'redo')
  && (value.cloneManifestPending === undefined || typeof value.cloneManifestPending === 'boolean')
  && (value.cloneSources === undefined || (Array.isArray(value.cloneSources) && value.cloneSources.length > 0
    && value.cloneSources.every((entry: any) => isObject(entry) && Object.keys(entry).length === 3
      && typeof entry.boardKey === 'string' && entry.boardKey.length > 0 && validId(entry.itemId)
      && isValidBoardCloneSource(entry.source))))
  && (value.commentCloneSources === undefined || (Array.isArray(value.commentCloneSources) && value.commentCloneSources.length > 0
    && value.commentCloneSources.every((entry: any) => isObject(entry) && Object.keys(entry).length === 3
      && typeof entry.boardKey === 'string' && entry.boardKey.length > 0 && validId(entry.itemId)
      && isValidCommentCloneSource(entry.source))))
  && (value.labelCloneSources === undefined || (Array.isArray(value.labelCloneSources) && value.labelCloneSources.length > 0
    && value.labelCloneSources.every((entry: any) => isObject(entry) && Object.keys(entry).length === 3
      && typeof entry.boardKey === 'string' && entry.boardKey.length > 0 && validId(entry.itemId)
      && entry.itemId !== entry.source?.itemId && isValidLabelCloneSource(entry.source))
    && validCrossOwnerLabelCopies(value.labelCloneSources,
      (key: any) => boards.find(([boardKey]: any) => boardKey === key)?.[1], (key: any) => value.captured[key])))
  && (value.mentionCloneSources === undefined || (Array.isArray(value.mentionCloneSources) && value.mentionCloneSources.length > 0
    && value.mentionCloneSources.every((entry: any) => isObject(entry) && Object.keys(entry).length === 3
      && typeof entry.boardKey === 'string' && entry.boardKey.length > 0 && validId(entry.itemId)
      && isValidMentionCloneSource(entry.source))))
  && (value.taskAssignmentCloneSources === undefined || (Array.isArray(value.taskAssignmentCloneSources) && value.taskAssignmentCloneSources.length > 0
    && value.taskAssignmentCloneSources.every((entry: any) => isObject(entry) && Object.keys(entry).length === 3
      && typeof entry.boardKey === 'string' && entry.boardKey.length > 0 && validId(entry.itemId)
      && isValidTaskAssignmentCloneSource(entry.source))))
  && (value.todoSharedCloneSources === undefined || (Array.isArray(value.todoSharedCloneSources) && value.todoSharedCloneSources.length > 0
    && value.todoSharedCloneSources.every((entry: any) => isObject(entry) && Object.keys(entry).length === 3
      && typeof entry.boardKey === 'string' && entry.boardKey.length > 0 && validId(entry.itemId)
      && isValidTodoSharedCloneSource(entry.source, boards.find(([key]: any) => key === entry.boardKey)?.[1]?.payload?.ownerUserId)
      && entry.source.tasks.every((task: any) => task.sourceTaskId !== task.targetTaskId))))
  && (value.cloneManifestPending
    ? ((value.cloneSources?.length > 0 || value.commentCloneSources?.length > 0 || value.labelCloneSources?.length > 0 || value.mentionCloneSources?.length > 0 || value.taskAssignmentCloneSources?.length > 0 || value.todoSharedCloneSources?.length > 0)
      && !value.body.operations.some((operation: any) => ['boards.clone', 'comments.clone', 'labels.clone', 'mentions.clone', 'tasks.cloneAssignments', 'tasks.pasteCutAssignments', 'todos.cloneShared'].includes(operation.type)))
    : value.cloneSources === undefined && value.commentCloneSources === undefined && value.labelCloneSources === undefined && value.mentionCloneSources === undefined && value.taskAssignmentCloneSources === undefined && value.todoSharedCloneSources === undefined);
const validQuickNoteTransferFlight = (value: any) => value.kind === 'quick-note-transfer'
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
const validFlight = (value: any, boards: any) => value === null || (validFlightHeader(value)
  && (validOperationFlight(value, boards) || validQuickNoteTransferFlight(value)));
const validCompactHistory = (value: any) => Array.isArray(value) && value.every(entry => isObject(entry)
  && Object.keys(entry).length >= 4 && Object.keys(entry).length <= 6
  && ['root', 'mutationId', 'boardIds', 'inverseOperations'].every(key => Object.prototype.hasOwnProperty.call(entry, key))
  && Object.keys(entry).every(key => ['root', 'mutationId', 'boardIds', 'inverseOperations', 'boardRevisions', 'positionFollowupRevision'].includes(key))
  && typeof entry.root === 'string'
  && typeof entry.mutationId === 'string' && entry.mutationId.length > 0
  && Array.isArray(entry.boardIds)
  && entry.boardIds.every((id: any) => typeof id === 'string' && id.length > 0)
  && new Set<any>(entry.boardIds).size === entry.boardIds.length
  && (entry.boardRevisions === undefined || isObject(entry.boardRevisions)
    && Object.entries<any>(entry.boardRevisions).every(([id, revision]) => entry.boardIds.includes(id)
      && Number.isSafeInteger(revision) && revision >= 0))
  && (entry.positionFollowupRevision === undefined
    || (Number.isSafeInteger(entry.positionFollowupRevision) && entry.positionFollowupRevision >= 0
      && isObject(entry.boardRevisions) && Object.keys(entry.boardRevisions).length === entry.boardIds.length
      && entry.boardIds.every((id: any) => Object.hasOwn(entry.boardRevisions, id))
      && Array.isArray(entry.inverseOperations) && entry.inverseOperations.length === 1
      && ['mutation.undo', 'mutation.undoGroup'].includes(entry.inverseOperations[0]?.type)
      && !Object.hasOwn(entry.inverseOperations[0], 'quickNoteEffects')
      && (entry.inverseOperations[0]?.type === 'mutation.undo'
        ? entry.inverseOperations[0].targetMutationId === entry.mutationId
        : isValidMutationUndoGroup(entry.inverseOperations[0])
          && entry.inverseOperations[0].targetMutationIds.at(-1) === entry.mutationId)))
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
export const parseRecoveryEnvelope = (raw: any) => {
  if (raw === null || raw === undefined) return { envelope: null, error: null };
  let value;
  try { value = JSON.parse(raw); } catch { return { envelope: null as any, error: 'Saved recovery data is not valid JSON.' }; }
  if (!isObject(value)) return { envelope: null, error: 'Saved recovery data has an invalid format.' };
  if (value.version !== RECOVERY_VERSION) return { envelope: null, error: 'Saved recovery data uses an unsupported version.' };
  if (!hasOnlyKeys(value, ['version', 'protocolVersion', 'boards', 'flight', 'status', 'error', 'past', 'future'], ['protocolBlocked'])) {
    return { envelope: null, error: 'Saved recovery data has an invalid format.' };
  }
  if (!Array.isArray(value.boards) || !value.boards.every((entry: any) => Array.isArray(entry) && entry.length === 2
    && typeof entry[0] === 'string' && validBoard(entry[1]))) return { envelope: null, error: 'Saved recovery data has invalid board entries.' };
  if (value.boards.some(([id, board]: any) => id !== (board.shared ? `shared:${board.stableId}` : board.stableId)
      || board.requestId !== board.stableId || board.payload.boardId !== board.stableId)) {
    return { envelope: null, error: 'Saved recovery data has inconsistent board identities.' };
  }
  if (new Set<any>(value.boards.map(([id]: any) => id)).size !== value.boards.length) return { envelope: null, error: 'Saved recovery data has duplicate board entries.' };
  const boardIdentities = value.boards.map(([, board]: any) => `${board.shared ? 'shared' : 'owner'}\u0000${board.stableId}`);
  if (new Set<any>(boardIdentities).size !== boardIdentities.length) return { envelope: null, error: 'Saved recovery data has duplicate board identities.' };
  if (!validFlight(value.flight, value.boards) || !validCompactHistory(value.past) || !validCompactHistory(value.future)) {
    return { envelope: null, error: 'Saved recovery data has invalid pending changes or history.' };
  }
  const hasBoardKey = (id: any) => value.boards.some(([key]: any) => key === id);
  const savedBoards = new Map<any, any>(value.boards);
  for (const [boardKey, board] of savedBoards) {
    const desiredComments = collectNonemptyCommentIds(board.desired);
    const baselineComments = collectNonemptyCommentIds(board.baseline);
    for (const [threadId, source] of Object.entries<any>(board.commentCloneSources || {})) {
      if (!desiredComments.has(threadId) || baselineComments.has(threadId)
          || !isValidCommentCloneSource(source, board.payload?.ownerUserId)) {
        return { envelope: null, error: `Saved comment copies on ${boardKey} are invalid.` };
      }
    }
    const desiredLabelLinks = collectLabelCloneTargetIds(board.desired);
    const baselineLabelLinks = collectLabelCloneTargetIds(board.baseline);
    for (const [itemId, source] of Object.entries<any>(board.labelCloneSources || {})) {
      if (!desiredLabelLinks.has(itemId) || baselineLabelLinks.has(itemId)
          || !isValidLabelCloneSourceForDestination(source, board.payload?.ownerUserId)
          || (source.ownerUserId !== board.payload?.ownerUserId
            && (source.namespace !== 'shared'
              || !isSafeCrossOwnerLabelCopyItem(findLabeledItem(board.desired, itemId))))) {
        return { envelope: null, error: `Saved Link label copies on ${boardKey} are invalid.` };
      }
    }
    const desiredMentionIds = collectMentionCloneIds(board.desired);
    const baselineMentionIds = collectMentionCloneIds(board.baseline);
    for (const [itemId, source] of Object.entries<any>(board.mentionCloneSources || {})) {
      if (!desiredMentionIds.has(itemId) || baselineMentionIds.has(itemId)
          || !isValidMentionCloneSource(source, board.payload?.ownerUserId)) {
        return { envelope: null, error: `Saved mention copies on ${boardKey} are invalid.` };
      }
    }
    const desiredTodos = collectTodoTaskIds(board.desired);
    const baselineTodos = collectTodoTaskIds(board.baseline);
    for (const [itemId, source] of Object.entries<any>(board.taskAssignmentCloneSources || {})) {
      const tasks = desiredTodos.get(itemId);
      if (!tasks || baselineTodos.has(itemId) || !isValidTaskAssignmentCloneSource(source, board.payload?.ownerUserId)
          || source.tasks.some((task: any) => !tasks.has(task.targetTaskId))) {
        return { envelope: null, error: `Saved task assignment copies on ${boardKey} are invalid.` };
      }
    }
    for (const [itemId, source] of Object.entries<any>(board.todoSharedCloneSources || {})) {
      const target = findTodoItem(board.desired, itemId);
      if (!target || findTodoItem(board.baseline, itemId)
          || !isValidTodoSharedCloneSource(source, board.payload?.ownerUserId)
          || !isSafeCrossOwnerTodoCopyItem(target)
          || source.tasks.length !== target.data.tasks.length) {
        return { envelope: null, error: `Saved To-do copies on ${boardKey} are invalid.` };
      }
    }
  }
  const identifiesBoard = (id: any, shared: any) => value.boards.some(([key, board]: any) => board.shared === shared
    && (key === id || board.requestId === id || board.stableId === id));
  const capturedBoard = (id: any, rootBoard: any) => Object.entries<any>(value.flight.captured).map(([key, items]) => ({
    key, items, board: savedBoards.get(key)
  })).find(entry => entry.board?.shared === rootBoard?.shared
    && (entry.key === id || entry.board.requestId === id || entry.board.stableId === id));
  const identifiesRestoreBoard = (id: any, rootBoard: any, restoreOperation: any, captured: any) => {
    if (identifiesBoard(id, rootBoard.shared)) return true;
    if (!restoreOperation || restoreOperation.destination.boardId !== id
        || typeof rootBoard.payload?.ownerUserId !== 'string') return false;
    return Object.keys(captured).some(key => {
      const board = savedBoards.get(key);
      return board?.stableId === id && board.payload?.ownerUserId === rootBoard.payload.ownerUserId;
    });
  };
  const historyBoardIds = (entry: any) => entry.boardIds;
  if (value.flight) {
    const rootBoard = savedBoards.get(value.flight.root);
    const operations = Array.isArray(value.flight.body.operations) ? value.flight.body.operations : [];
    const transferFlight = value.flight.kind === 'quick-note-transfer';
    const restoreOperation = operations.find((operation: any) => operation.type === 'item.restoreTo');
    const undoGroup = operations.find((operation: any) => operation.type === 'mutation.undoGroup');
    const invalidSyncedOperation = operations.some((operation: any) => {
      if (operation.type === 'board.background') {
        return operation.boardId !== rootBoard?.stableId
          || operation.expectedBoardRevision !== value.flight.body.baseRevision;
      }
      if (operation.type === 'board.template') {
        const targetId = operation.boardId || rootBoard?.stableId;
        const target = targetId && capturedBoard(targetId, rootBoard);
        const targetPayload = target?.board?.payload;
        const expectedRevision = target?.board?.stableId === rootBoard?.stableId
          ? value.flight.body.baseRevision : value.flight.body.boardRevisions?.[target?.board?.stableId];
        return !target || typeof rootBoard?.payload?.ownerUserId !== 'string'
          || targetPayload?.ownerUserId !== rootBoard.payload.ownerUserId
          || targetPayload?.accessRole !== 'owner' || targetPayload?.readOnly === true || targetPayload?.trashed === true
          || targetPayload?.kind !== 'board' || (targetPayload?.containerMode || 'board') !== 'board'
          || operation.expectedBoardRevision !== expectedRevision;
      }
      if (operation.type === 'board.applyTemplate') {
        const destination = rootBoard && capturedBoard(rootBoard.stableId, rootBoard);
        const source = capturedBoard(operation.templateBoardId, rootBoard);
        const sourcePayload = source?.board?.payload;
        return !destination || !Array.isArray(destination.items) || destination.items.length !== 0
          || !rootBoard?.payload || rootBoard.payload.kind !== 'board'
          || (rootBoard.payload.containerMode || 'board') !== 'board'
          || typeof rootBoard.payload.ownerUserId !== 'string' || rootBoard.payload.isTemplate === true
          || rootBoard.payload.revision !== value.flight.body.baseRevision
          || operation.templateBoardId === rootBoard.stableId
          || !source || !Array.isArray(source.items)
          || source.board?.stableId !== operation.templateBoardId
          || source.board?.revision !== operation.sourceRevisions[operation.templateBoardId]
          || JSON.stringify(source.items) !== JSON.stringify(source.board.baseline)
          || value.flight.body.boardRevisions?.[operation.templateBoardId] !== operation.sourceRevisions[operation.templateBoardId]
          || sourcePayload?.revision !== operation.sourceRevisions[operation.templateBoardId]
          || sourcePayload?.ownerUserId !== rootBoard.payload.ownerUserId
          || sourcePayload?.kind !== 'board'
          || (sourcePayload?.containerMode || 'board') !== 'board' || sourcePayload?.isTemplate !== true;
      }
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
      if (operation.type === NOTE_CONVERT_TYPE_OPERATION) {
        const target: any = capturedBoard(operation.boardId, rootBoard);
        const placement = target && findNotePlacement(target.items, operation.id);
        const parent = placement?.containerId
          ? target.items.find((item: any) => item.id === placement.containerId) : placement?.item;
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
        const placements = new Map<any, any>([...walkBoardItemTree(capturedItems)]
          .filter(entry => entry.kind !== 'attached-comment')
          .map(entry => [`${entry.containerId || ''}\u0000${entry.item.id}`, entry.item]));
        return operation.targets.some((targetRef: any) => placements.get(`${targetRef.containerId || ''}\u0000${targetRef.itemId}`)?.type !== 'link');
      }
      return false;
    });
    const deferredPositionFollowup = value.flight.deferredPositionFollowup;
    if (deferredPositionFollowup) {
      const captured = value.flight.captured[value.flight.root];
      const capturedById = new Map<any, any>(captured.map((item: any) => [item.id, item]));
      if (!rootBoard || value.flight.root !== (rootBoard.shared ? `shared:${rootBoard.stableId}` : rootBoard.stableId)
          || deferredPositionFollowup.rootBoardId !== rootBoard.stableId
          || deferredPositionFollowup.sourceMutationId !== value.flight.body.mutationId
          || value.flight.kind !== 'edit' || value.flight.cloneManifestPending
          || value.flight.cloneSources || value.flight.commentCloneSources || value.flight.labelCloneSources
          || value.flight.body.operations.some((operation: any) => [COLUMN_CONVERSION_OPERATION, 'boards.clone', 'comments.clone', 'labels.clone', 'labels.createAndAssign'].includes(operation.type))
          || value.flight.body.boardRevisions[rootBoard.stableId] === undefined
          || !value.flight.body.operations.some((operation: any) => operation.boardId === rootBoard.stableId)
          || deferredPositionFollowup.positions.some((position: any) => {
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
        ? value.past.filter((entry: any) => entry.mutationId === value.flight.positionFollowup.sourceMutationId)
        : [];
      const source = matchingSources[0];
      const followupOperations = operations;
      if (!rootBoard || value.flight.root !== (rootBoard.shared ? `shared:${rootBoard.stableId}` : rootBoard.stableId)
          || value.flight.body.baseRevision !== rootBoard.revision
          || Object.keys(value.flight.body.boardRevisions).length !== 1
          || value.flight.body.boardRevisions[rootBoard.stableId] !== rootBoard.revision
          || followupOperations.some((operation: any) => operation.boardId !== rootBoard.stableId)
          || (value.flight.positionFollowup && (rootBoard.revision !== value.flight.positionFollowup.sourceRootRevision
            || matchingSources.length > 1
            || (source && (value.past.at(-1) !== source || source.root !== value.flight.root
              || source.positionFollowupRevision !== value.flight.positionFollowup.sourceRootRevision))))) {
        return { envelope: null, error: 'Saved position follow-up has no matching source history.' };
      }
      const captured = value.flight.captured[value.flight.root];
      const baseline = rootBoard.baseline;
      const baselineById = new Map<any, any>(baseline.map((item: any) => [item.id, item]));
      const byId = new Map<any, any>(captured.map((item: any) => [item.id, item]));
      if (Object.keys(value.flight.captured).length !== 1
          || captured.length !== baseline.length
          || captured.some((item: any, index: any) => item.id !== baseline[index]?.id)) {
        return { envelope: null, error: 'Saved position follow-up contains unrelated captured changes.' };
      }
      const operatedIds = new Set<any>();
      const expected = baseline.map((item: any) => structuredClone(item));
      const expectedById = new Map<any, any>(expected.map((item: any) => [item.id, item]));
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
              || Object.values<any>(operation.changes).some(value => !Number.isFinite(value))) {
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
      if (expected.some((item: any, index: any) => JSON.stringify(item) !== JSON.stringify(captured[index]))) {
        return { envelope: null, error: 'Saved position follow-up contains unrelated captured changes.' };
      }
    }
    const restoreDestinationCaptured = restoreOperation && Object.keys(value.flight.captured).some(key => {
      const board = savedBoards.get(key);
      return board?.stableId === restoreOperation.destination.boardId
        && board.payload?.ownerUserId === rootBoard?.payload?.ownerUserId;
    });
    const pendingCloneTargets = new Set<any>((value.flight.cloneSources || []).map((entry: any) => `${entry.boardKey}\u0000${entry.itemId}`));
    const pendingCommentCloneTargetList = (value.flight.commentCloneSources || []).map((entry: any) => `${entry.boardKey}\u0000${entry.itemId}`);
    const pendingCommentCloneTargets = new Set<any>(pendingCommentCloneTargetList);
    const pendingLabelCloneTargetList = (value.flight.labelCloneSources || []).map((entry: any) => `${entry.boardKey}\u0000${entry.itemId}`);
    const pendingLabelCloneTargets = new Set<any>(pendingLabelCloneTargetList);
    const pendingMentionCloneTargetList = (value.flight.mentionCloneSources || []).map((entry: any) => `${entry.boardKey}\u0000${entry.itemId}`);
    const pendingMentionCloneTargets = new Set<any>(pendingMentionCloneTargetList);
    const pendingTaskAssignmentCloneTargetList = (value.flight.taskAssignmentCloneSources || []).map((entry: any) => `${entry.boardKey}\u0000${entry.itemId}`);
    const pendingTaskAssignmentCloneTargets = new Set<any>(pendingTaskAssignmentCloneTargetList);
    const pendingTodoSharedCloneTargetList = (value.flight.todoSharedCloneSources || []).map((entry: any) => `${entry.boardKey}\u0000${entry.itemId}`);
    const pendingTodoSharedCloneTargets = new Set<any>(pendingTodoSharedCloneTargetList);
    const completedCloneTargets = new Set<any>(operations
      .filter((operation: any) => operation.type === 'boards.clone')
      .flatMap((operation: any) => operation.sources.map((source: any) => source.newBoardId)));
    const completedCommentCloneTargets = new Set<any>(operations
      .filter((operation: any) => operation.type === 'comments.clone')
      .flatMap((operation: any) => operation.sources.map((source: any) => source.newThreadId)));
    const completedLabelCloneTargets = new Set<any>(operations
      .filter((operation: any) => operation.type === 'labels.clone')
      .flatMap((operation: any) => operation.sources.map((source: any) => source.newItemId)));
    const completedMentionCloneTargets = new Set<any>(operations
      .filter((operation: any) => operation.type === 'mentions.clone')
      .flatMap((operation: any) => operation.sources.map((source: any) => source.targetItemId)));
    const completedTaskAssignmentCloneTargets = new Set<any>(operations
      .filter((operation: any) => ['tasks.cloneAssignments', 'tasks.pasteCutAssignments'].includes(operation.type))
      .flatMap((operation: any) => {
        const board = [...savedBoards].find(([, candidate]) => candidate.stableId === operation.boardId);
        return board ? operation.targets.map((target: any) => `${board[0]}\u0000${target.targetItemId}`) : [];
      }));
    const completedTodoSharedCloneTargets = new Set<any>(operations
      .filter((operation: any) => operation.type === 'todos.cloneShared')
      .flatMap((operation: any) => {
        const board = [...savedBoards].find(([, candidate]) => candidate.stableId === operation.boardId);
        return board ? operation.sources.map((source: any) => `${board[0]}\u0000${source.newItemId}`) : [];
      }));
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
      || pendingTaskAssignmentCloneTargets.size !== pendingTaskAssignmentCloneTargetList.length
      || pendingTodoSharedCloneTargets.size !== pendingTodoSharedCloneTargetList.length
      || (value.flight.commentCloneSources || []).some((entry: any) => {
        const destination = savedBoards.get(entry.boardKey);
        return !destination || !hasBoardKey(entry.boardKey)
          || !sameCommentCloneSource(destination.commentCloneSources?.[entry.itemId], entry.source)
          || !Object.hasOwn(value.flight.captured, entry.boardKey)
          || !collectNonemptyCommentIds(destination.desired).has(entry.itemId)
          || collectNonemptyCommentIds(destination.baseline).has(entry.itemId)
          || !collectNonemptyCommentIds(value.flight.captured[entry.boardKey]).has(entry.itemId);
      })
      || (value.flight.labelCloneSources || []).some((entry: any) => {
        const destination = savedBoards.get(entry.boardKey);
        return !destination || !hasBoardKey(entry.boardKey)
          || !sameLabelCloneSource(destination.labelCloneSources?.[entry.itemId], entry.source)
          || !Object.hasOwn(value.flight.captured, entry.boardKey)
          || !collectLabelCloneTargetIds(destination.desired).has(entry.itemId)
          || collectLabelCloneTargetIds(destination.baseline).has(entry.itemId)
          || !collectLabelCloneTargetIds(value.flight.captured[entry.boardKey]).has(entry.itemId);
      })
      || pendingMentionCloneTargets.size !== pendingMentionCloneTargetList.length
      || (value.flight.mentionCloneSources || []).some((entry: any) => {
        const destination = savedBoards.get(entry.boardKey);
        return !destination || !hasBoardKey(entry.boardKey)
          || !sameMentionCloneSource(destination.mentionCloneSources?.[entry.itemId], entry.source)
          || !Object.hasOwn(value.flight.captured, entry.boardKey)
          || !collectMentionCloneIds(destination.desired).has(entry.itemId)
          || collectMentionCloneIds(destination.baseline).has(entry.itemId)
          || !collectMentionCloneIds(value.flight.captured[entry.boardKey]).has(entry.itemId);
      })
      || (value.flight.taskAssignmentCloneSources || []).some((entry: any) => {
        const destination = savedBoards.get(entry.boardKey);
        const desiredTasks = destination && collectTodoTaskIds(destination.desired).get(entry.itemId);
        const capturedTasks = collectTodoTaskIds(value.flight.captured[entry.boardKey]).get(entry.itemId);
        const baselineTasks = destination && collectTodoTaskIds(destination.baseline).get(entry.itemId);
        return !destination || !hasBoardKey(entry.boardKey)
          || !sameTaskAssignmentCloneSource(destination.taskAssignmentCloneSources?.[entry.itemId], entry.source)
          || !Object.hasOwn(value.flight.captured, entry.boardKey)
          || !isValidTaskAssignmentCloneSource(entry.source, destination.payload?.ownerUserId)
          || !desiredTasks || baselineTasks
          || entry.source.tasks.some((task: any) => !desiredTasks.has(task.targetTaskId) || !capturedTasks?.has(task.targetTaskId));
      })
      || (value.flight.todoSharedCloneSources || []).some((entry: any) => {
        const destination = savedBoards.get(entry.boardKey);
        const desired = destination && findTodoItem(destination.desired, entry.itemId);
        const captured = findTodoItem(value.flight.captured[entry.boardKey], entry.itemId);
        return !destination || !hasBoardKey(entry.boardKey)
          || !sameTodoSharedCloneSource(destination.todoSharedCloneSources?.[entry.itemId], entry.source)
          || !Object.hasOwn(value.flight.captured, entry.boardKey)
          || !desired || !captured || findTodoItem(destination.baseline, entry.itemId)
          || !isSafeCrossOwnerTodoCopyItem(desired) || !isSafeCrossOwnerTodoCopyItem(captured)
          || entry.source.tasks.length !== desired.data.tasks.length;
      })
      || (value.flight.cloneSources || []).some((entry: any) => {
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
            || !collectLabelCloneTargetIds(value.flight.captured[boardKey]).has(itemId)
            || collectLabelCloneTargetIds(board.baseline).has(itemId)) return false;
        return !pendingLabelCloneTargets.has(`${boardKey}\u0000${itemId}`)
          && !completedLabelCloneTargets.has(itemId);
      }) || [...Object.keys(board.mentionCloneSources || {})].some(itemId => {
        if (!Object.hasOwn(value.flight.captured, boardKey)
            || !collectMentionCloneIds(value.flight.captured[boardKey]).has(itemId)
            || collectMentionCloneIds(board.baseline).has(itemId)) return false;
        return !pendingMentionCloneTargets.has(`${boardKey}\u0000${itemId}`)
          && !completedMentionCloneTargets.has(itemId);
      }) || [...Object.keys(board.taskAssignmentCloneSources || {})].some(itemId => {
        if (!Object.hasOwn(value.flight.captured, boardKey)
            || !collectTodoTaskIds(value.flight.captured[boardKey]).has(itemId)
            || collectTodoTaskIds(board.baseline).has(itemId)) return false;
        return !pendingTaskAssignmentCloneTargets.has(`${boardKey}\u0000${itemId}`)
          && !completedTaskAssignmentCloneTargets.has(`${boardKey}\u0000${itemId}`);
      }) || [...Object.keys(board.todoSharedCloneSources || {})].some(itemId => {
        if (!Object.hasOwn(value.flight.captured, boardKey)
            || !findTodoItem(value.flight.captured[boardKey], itemId)
            || findTodoItem(board.baseline, itemId)) return false;
        return !pendingTodoSharedCloneTargets.has(`${boardKey}\u0000${itemId}`)
          && !completedTodoSharedCloneTargets.has(`${boardKey}\u0000${itemId}`);
      }))) {
      return { envelope: null, error: 'Saved pending changes refer to missing boards.' };
    }
  }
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
        || historyBoardIds(history).some((id: any) => !identifiesBoard(id, rootBoard.shared) && !sameOwnerBoard(id))) {
      return { envelope: null, error: 'Saved history refers to missing boards.' };
    }
  }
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
    const isCleanOlderProtocol = value.protocolVersion < BOARD_OPERATION_PROTOCOL_VERSION
      && value.status === 'saved'
      && value.error === ''
      && value.protocolBlocked !== true
      && value.flight === null
      && value.boards.every(([, board]: any) => JSON.stringify(board.baseline) === JSON.stringify(board.desired)
        && Object.keys(board.cloneSources || {}).length === 0
        && Object.keys(board.commentCloneSources || {}).length === 0
        && Object.keys(board.labelCloneSources || {}).length === 0
        && Object.keys(board.mentionCloneSources || {}).length === 0
        && Object.keys(board.taskAssignmentCloneSources || {}).length === 0
        && Object.keys(board.todoSharedCloneSources || {}).length === 0);
    if (isCleanOlderProtocol) return { envelope: null, error: null };
    return { envelope: null, error: 'Saved recovery data came from an incompatible app or server version. Download it before updating.' };
  }
  return { envelope: value, error: null };
};
