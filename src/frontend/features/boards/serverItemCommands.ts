import { isCommentOperationType, validateCommentOperation } from '../../../shared/domain/commentOperations';
import { COLUMN_CONVERSION_OPERATION, validateColumnConversion } from '../../../shared/domain/columnConversion';
import { ITEM_TYPES, supportsAttachedComments, supportsItemReactions } from '../../../shared/domain/itemTypes';
import { isValidBoardBackgroundOperation } from '../../../shared/domain/boardBackground';
import { isItemReactionOperationType, validateItemReactionOperation } from '../../../shared/domain/itemReactions';
import { isTablePasteOperationType, validateTablePasteOperation } from '../../../shared/domain/tablePaste';
import { isTaskAssignmentOperationType, isTaskCutOperationType, validateTaskAssignmentOperation, validateTaskCutOperation } from '../../../shared/domain/taskAssignments';
import { NOTE_CONVERT_TYPE_OPERATION } from '../../../shared/domain/operationTypes';

const COMMAND_ID_PATTERN = /^[0-9A-Za-z_-]{1,128}$/;
const NOTE_CONVERSION_KEYS = ['type', 'boardId', 'id', 'containerId', 'expectedItemRevision', 'expectedGroupRevision', 'targetType'];
const isCommandId = (value: any) => typeof value === 'string' && COMMAND_ID_PATTERN.test(value);
const isOptionalCommandId = (value: any) => value === undefined || isCommandId(value);

const hasValidNoteConversionFields = (operation: any) => isCommandId(operation.id)
  && isOptionalCommandId(operation.boardId)
  && isOptionalCommandId(operation.containerId)
  && ['note', 'document'].includes(operation.targetType)
  && Number.isSafeInteger(operation.expectedItemRevision) && operation.expectedItemRevision >= 0
  && (operation.expectedGroupRevision === undefined
    || (Number.isSafeInteger(operation.expectedGroupRevision) && operation.expectedGroupRevision >= 1));

const validateNoteConversion = (operation: any) => {
  if (!operation || operation.type !== NOTE_CONVERT_TYPE_OPERATION
      || Object.keys(operation).some(key => !NOTE_CONVERSION_KEYS.includes(key))
      || !hasValidNoteConversionFields(operation)) {
    return 'Invalid note conversion.';
  }
  return null;
};
const validateBoardTemplate = (operation: any) => {
  const keys = Object.keys(operation || {});
  if (operation?.type !== 'board.template'
      || keys.some(key => !['type', 'boardId', 'expectedBoardRevision', 'isTemplate'].includes(key))
      || typeof operation.boardId !== 'string' || !/^[0-9A-Za-z_-]{1,128}$/.test(operation.boardId)
      || !Number.isSafeInteger(operation.expectedBoardRevision) || operation.expectedBoardRevision < 0
      || typeof operation.isTemplate !== 'boolean') return 'Invalid board template change.';
  return null;
};
const validateBoardApplyTemplate = (operation: any) => {
  if (operation?.type !== 'board.applyTemplate'
      || Object.keys(operation).some(key => !['type', 'templateBoardId', 'sourceRevisions'].includes(key))
      || typeof operation.templateBoardId !== 'string' || !/^[0-9A-Za-z_-]{1,128}$/.test(operation.templateBoardId)
      || !operation.sourceRevisions || typeof operation.sourceRevisions !== 'object' || Array.isArray(operation.sourceRevisions)
      || !Object.keys(operation.sourceRevisions).length
      || Object.entries<any>(operation.sourceRevisions).some(([id, revision]) => !/^[0-9A-Za-z_-]{1,128}$/.test(id)
        || !Number.isSafeInteger(revision) || revision < 0)
      || !Object.hasOwn(operation.sourceRevisions, operation.templateBoardId)) return 'Invalid board template application.';
  return null;
};

const findCommandCard = (parent: any, cardId: any) => (
  parent?.type === ITEM_TYPES.COLUMN ? parent.data?.cards?.find((card: any) => card.id === cardId) : null
);
const commandTarget = (parent: any, snapshot: any) => (
  snapshot.cardId === undefined ? parent : findCommandCard(parent, snapshot.cardId)
);
const COMMENT_COMMAND_FIELDS: Record<string, string[]> = {
  'comment.react': ['type', 'itemId', 'cardId', 'threadId', 'messageId', 'emoji'],
  'comment.thread.delete': ['type', 'itemId', 'cardId', 'threadId'],
  'comment.thread.detach': ['type', 'itemId', 'cardId', 'threadId', 'x', 'y', 'section', 'beforeItemId']
};
const DEFAULT_COMMENT_COMMAND_FIELDS = ['type', 'itemId', 'cardId', 'threadId', 'messageId', 'content'];
const BOARD_COMMAND_KINDS = new Set(['background', 'boardTemplate', 'boardApplyTemplate']);
const LOCKING_COMMAND_KINDS = new Set(['conversion', 'noteConversion', 'boardTemplate', 'boardApplyTemplate']);
const validateBackgroundCommand = (operation: any) => isValidBoardBackgroundOperation(operation) ? null : 'Invalid board background.';
const commandKindOf = (type: any) => {
  if (type === 'board.background') return 'background';
  if (type === 'board.template') return 'boardTemplate';
  if (type === 'board.applyTemplate') return 'boardApplyTemplate';
  if (type === COLUMN_CONVERSION_OPERATION) return 'conversion';
  if (type === NOTE_CONVERT_TYPE_OPERATION) return 'noteConversion';
  if (isTablePasteOperationType(type)) return 'tablePaste';
  if (isItemReactionOperationType(type)) return 'itemReaction';
  if (isTaskAssignmentOperationType(type)) return 'taskAssignment';
  if (isTaskCutOperationType(type)) return 'taskCut';
  if (isCommentOperationType(type)) return 'comment';
  return null;
};
const COMMAND_SPECS: Record<string, { fields?: string[], validate: (operation: any) => any }> = {
  background: { fields: ['type', 'background'], validate: validateBackgroundCommand },
  boardTemplate: { fields: ['type', 'boardId', 'isTemplate'], validate: validateBoardTemplate },
  boardApplyTemplate: { fields: ['type', 'templateBoardId', 'sourceRevisions'], validate: validateBoardApplyTemplate },
  conversion: { fields: ['type', 'itemId', 'colorSelection', 'boardPaletteJson'], validate: validateColumnConversion },
  noteConversion: { fields: ['type', 'itemId', 'containerId', 'targetType'], validate: validateNoteConversion },
  tablePaste: { fields: ['type', 'itemId', 'cardId', 'destination', 'clipboard'], validate: validateTablePasteOperation },
  itemReaction: { fields: ['type', 'itemId', 'cardId', 'emoji'], validate: validateItemReactionOperation },
  taskAssignment: { fields: ['type', 'itemId', 'cardId', 'taskId', 'assigneeIds', 'showAssignments'], validate: validateTaskAssignmentOperation },
  taskCut: { fields: ['type', 'itemId', 'cardId', 'taskId', 'expectedTask'], validate: validateTaskCutOperation },
  comment: { validate: validateCommentOperation }
};
const commandValidationInput = (kind: any, snapshot: any) => {
  if (kind === 'boardTemplate') return { ...snapshot, expectedBoardRevision: 0 };
  if (kind === 'boardApplyTemplate') return snapshot;
  if (kind === 'background') return { ...snapshot, boardId: 'board', expectedBoardRevision: 0 };
  if (kind === 'noteConversion') {
    return { type: snapshot.type, id: snapshot.itemId, containerId: snapshot.containerId, targetType: snapshot.targetType, expectedItemRevision: 0 };
  }
  return { ...snapshot, expectedItemRevision: 0 };
};
const sameTaskChips = (task: any, expectedTask: any) => ['due', 'assigneeIds', 'showAssignments', 'showDueDate'].every(field => (
  Object.hasOwn(task, field) === Object.hasOwn(expectedTask, field)
    && (!Object.hasOwn(expectedTask, field) || JSON.stringify(task[field]) === JSON.stringify(expectedTask[field]))
));
const COMMAND_TARGET_CHECKS: Record<string, (parent: any, snapshot: any) => any> = {
  itemReaction(parent, snapshot) {
    const target = commandTarget(parent, snapshot);
    if (!supportsItemReactions(target)) throw new Error('The item is no longer available for reactions.');
    return parent;
  },
  tablePaste(parent, snapshot) {
    if (commandTarget(parent, snapshot)?.type !== 'table') throw new Error('The table is no longer on this board.');
    return parent;
  },
  taskAssignment(parent, snapshot) {
    const target = commandTarget(parent, snapshot);
    if (target?.type !== ITEM_TYPES.TODO || !target.data?.tasks?.some((task: any) => task.id === snapshot.taskId)) {
      throw new Error('The task is no longer on this board.');
    }
    return parent;
  },
  taskCut(parent, snapshot) {
    const target = commandTarget(parent, snapshot);
    const task = target?.type === ITEM_TYPES.TODO
      ? target.data?.tasks?.find((entry: any) => entry.id === snapshot.taskId) : null;
    if (!task || JSON.stringify(task.content) !== JSON.stringify(snapshot.expectedTask.content)) {
      throw new Error('The task changed before the cut could be saved.');
    }
    if (!sameTaskChips(task, snapshot.expectedTask)) throw new Error('The task chips changed before the cut could be saved.');
    return parent;
  },
  noteConversion(parent, snapshot) {
    const target = snapshot.containerId === undefined ? parent : findCommandCard(parent, snapshot.itemId);
    if (!target || !['note', 'document'].includes(target.type)) throw new Error('The note is no longer on this board.');
    return snapshot.containerId === undefined ? target : parent;
  }
};
const commentThreadTarget = (parent: any, snapshot: any) => {
  const host = snapshot.cardId === undefined
    ? supportsAttachedComments(parent) ? parent : null
    : parent?.type === ITEM_TYPES.COLUMN
      ? parent.data?.cards?.find((card: any) => card.id === snapshot.cardId && supportsAttachedComments(card)) : null;
  const threadExists = host?.data?.attachedComments?.some((thread: any) => thread.type === ITEM_TYPES.COMMENT && thread.id === snapshot.threadId);
  if (threadExists) return parent;
  throw new Error('The comment thread is no longer on this board.');
};
const resolveCommandTarget = (kind: any, snapshot: any, items: any) => {
  const parent = items.find((item: any) => item.id === (kind === 'noteConversion' && snapshot.containerId ? snapshot.containerId : snapshot.itemId));
  const check = COMMAND_TARGET_CHECKS[kind];
  if (check) return check(parent, snapshot);
  if (snapshot.threadId !== undefined) return commentThreadTarget(parent, snapshot);
  const conversion = kind === 'conversion';
  const target = commandTarget(parent, snapshot);
  if (target?.type !== (conversion ? 'column' : 'comment')) {
    throw new Error(conversion ? 'The column is no longer on this board.' : 'The comment thread is no longer on this board.');
  }
  return parent;
};

/** Server-owned changes use the same save queue and exact-request recovery. */
export function prepareServerItemCommand(command: any) {
  const kind = commandKindOf(command?.type);
  if (!kind) throw new Error('Invalid item command.');
  const spec = COMMAND_SPECS[kind];
  const allowed = spec.fields || COMMENT_COMMAND_FIELDS[command.type] || DEFAULT_COMMENT_COMMAND_FIELDS;
  if (Object.keys(command).some(key => !allowed.includes(key))) throw new Error('The item command contains unsupported fields.');
  if (kind === 'boardTemplate' && validateBoardTemplate({ ...command, expectedBoardRevision: 0 })) throw new Error('Invalid board template change.');
  if (kind === 'boardApplyTemplate' && validateBoardApplyTemplate(command)) throw new Error('Invalid board template application.');
  const snapshot = structuredClone(command);
  const validate = spec.validate;
  const error = validate(commandValidationInput(kind, snapshot));
  if (error) throw new Error(error);
  return {
    snapshot,
    validate,
    locksBoard: LOCKING_COMMAND_KINDS.has(kind),
    target(items: any, boardRevision: any) {
      if (BOARD_COMMAND_KINDS.has(kind)) return { revision: boardRevision };
      return resolveCommandTarget(kind, snapshot, items);
    }
  };
}
