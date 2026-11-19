import { isCommentOperationType, validateCommentOperation } from '../../../shared/domain/commentOperations';
import { COLUMN_CONVERSION_OPERATION, validateColumnConversion } from '../../../shared/domain/columnConversion';
import { ITEM_TYPES, supportsAttachedComments, supportsItemReactions } from '../../../shared/domain/itemTypes';
import { isValidBoardBackgroundOperation } from '../../../shared/domain/boardBackground';
import { isItemReactionOperationType, validateItemReactionOperation } from '../../../shared/domain/itemReactions';
import { isTablePasteOperationType, validateTablePasteOperation } from '../../../shared/domain/tablePaste';
import { isTaskAssignmentOperationType, isTaskCutOperationType, validateTaskAssignmentOperation, validateTaskCutOperation } from '../../../shared/domain/taskAssignments';
import { NOTE_CONVERT_TYPE_OPERATION } from '../../../shared/domain/operationTypes';

const validateNoteConversion = (operation: any) => {
  if (!operation || operation.type !== NOTE_CONVERT_TYPE_OPERATION
      || Object.keys(operation).some(key => !['type', 'boardId', 'id', 'containerId', 'expectedItemRevision', 'expectedGroupRevision', 'targetType'].includes(key))
      || typeof operation.id !== 'string' || !/^[0-9A-Za-z_-]{1,128}$/.test(operation.id)
      || (operation.boardId !== undefined && (typeof operation.boardId !== 'string' || !/^[0-9A-Za-z_-]{1,128}$/.test(operation.boardId)))
      || (operation.containerId !== undefined && (typeof operation.containerId !== 'string' || !/^[0-9A-Za-z_-]{1,128}$/.test(operation.containerId)))
      || !['note', 'document'].includes(operation.targetType)
      || !Number.isSafeInteger(operation.expectedItemRevision) || operation.expectedItemRevision < 0
      || (operation.expectedGroupRevision !== undefined && (!Number.isSafeInteger(operation.expectedGroupRevision) || operation.expectedGroupRevision < 1))) {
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

/** Server-owned changes use the same save queue and exact-request recovery. */
export function prepareServerItemCommand(command: any) {
  const conversion = command?.type === COLUMN_CONVERSION_OPERATION;
  const noteConversion = command?.type === NOTE_CONVERT_TYPE_OPERATION;
  const background = command?.type === 'board.background';
  const boardTemplate = command?.type === 'board.template';
  const boardApplyTemplate = command?.type === 'board.applyTemplate';
  const itemReaction = isItemReactionOperationType(command?.type);
  const tablePaste = isTablePasteOperationType(command?.type);
  const taskAssignment = isTaskAssignmentOperationType(command?.type);
  const taskCut = isTaskCutOperationType(command?.type);
  if (!conversion && !noteConversion && !background && !boardTemplate && !boardApplyTemplate && !itemReaction && !tablePaste && !taskAssignment && !taskCut && !isCommentOperationType(command?.type)) throw new Error('Invalid item command.');
  const allowed = background ? ['type', 'background'] : boardTemplate ? ['type', 'boardId', 'isTemplate'] : boardApplyTemplate ? ['type', 'templateBoardId', 'sourceRevisions'] : conversion
    ? ['type', 'itemId', 'colorSelection', 'boardPaletteJson']
    : noteConversion ? ['type', 'itemId', 'containerId', 'targetType']
    : tablePaste ? ['type', 'itemId', 'cardId', 'destination', 'clipboard']
    : itemReaction ? ['type', 'itemId', 'cardId', 'emoji']
    : taskAssignment ? ['type', 'itemId', 'cardId', 'taskId', 'assigneeIds', 'showAssignments']
      : taskCut ? ['type', 'itemId', 'cardId', 'taskId', 'expectedTask']
    : command.type === 'comment.react'
      ? ['type', 'itemId', 'cardId', 'threadId', 'messageId', 'emoji']
      : command.type === 'comment.thread.delete'
        ? ['type', 'itemId', 'cardId', 'threadId']
      : command.type === 'comment.thread.detach'
        ? ['type', 'itemId', 'cardId', 'threadId', 'x', 'y', 'section', 'beforeItemId']
        : ['type', 'itemId', 'cardId', 'threadId', 'messageId', 'content'];
  if (Object.keys(command).some(key => !allowed.includes(key))) throw new Error('The item command contains unsupported fields.');
  if (boardTemplate && validateBoardTemplate({ ...command, expectedBoardRevision: 0 })) throw new Error('Invalid board template change.');
  if (boardApplyTemplate && validateBoardApplyTemplate(command)) throw new Error('Invalid board template application.');
  const snapshot = structuredClone(command);
  const validate = boardTemplate ? validateBoardTemplate : boardApplyTemplate ? validateBoardApplyTemplate
    : background ? (operation: any) => isValidBoardBackgroundOperation(operation) ? null : 'Invalid board background.'
    : conversion ? validateColumnConversion : noteConversion ? validateNoteConversion
      : tablePaste ? validateTablePasteOperation
      : itemReaction ? validateItemReactionOperation
      : taskAssignment ? validateTaskAssignmentOperation : taskCut ? validateTaskCutOperation : validateCommentOperation;
  const error = validate(boardTemplate
    ? { ...snapshot, expectedBoardRevision: 0 }
    : boardApplyTemplate
    ? snapshot
    : background
    ? { ...snapshot, boardId: 'board', expectedBoardRevision: 0 }
    : noteConversion
    ? { type: snapshot.type, id: snapshot.itemId, containerId: snapshot.containerId, targetType: snapshot.targetType, expectedItemRevision: 0 }
      : { ...snapshot, expectedItemRevision: 0 });
  if (error) throw new Error(error);
  return {
    snapshot,
    validate,
    locksBoard: conversion || noteConversion || boardTemplate || boardApplyTemplate,
    target(items: any, boardRevision: any) {
      if (background || boardTemplate || boardApplyTemplate) return { revision: boardRevision };
      const parent = items.find((item: any) => item.id === (noteConversion && snapshot.containerId ? snapshot.containerId : snapshot.itemId));
      if (itemReaction) {
        const target = snapshot.cardId === undefined ? parent
          : parent?.type === 'column' ? parent.data?.cards?.find((card: any) => card.id === snapshot.cardId) : null;
        if (!supportsItemReactions(target)) throw new Error('The item is no longer available for reactions.');
        return parent;
      }
      if (tablePaste) {
        const target = snapshot.cardId === undefined ? parent
          : parent?.type === ITEM_TYPES.COLUMN ? parent.data?.cards?.find((card: any) => card.id === snapshot.cardId) : null;
        if (target?.type !== 'table') throw new Error('The table is no longer on this board.');
        return parent;
      }
      if (taskAssignment) {
        const target = snapshot.cardId === undefined ? parent
          : parent?.type === ITEM_TYPES.COLUMN ? parent.data?.cards?.find((card: any) => card.id === snapshot.cardId) : null;
        if (target?.type !== ITEM_TYPES.TODO || !target.data?.tasks?.some((task: any) => task.id === snapshot.taskId)) {
          throw new Error('The task is no longer on this board.');
        }
        return parent;
      }
      if (taskCut) {
        const target = snapshot.cardId === undefined ? parent
          : parent?.type === ITEM_TYPES.COLUMN ? parent.data?.cards?.find((card: any) => card.id === snapshot.cardId) : null;
        const task = target?.type === ITEM_TYPES.TODO
          ? target.data?.tasks?.find((entry: any) => entry.id === snapshot.taskId) : null;
        if (!task || JSON.stringify(task.content) !== JSON.stringify(snapshot.expectedTask.content)) {
          throw new Error('The task changed before the cut could be saved.');
        }
        for (const field of ['due', 'assigneeIds', 'showAssignments', 'showDueDate']) {
          if (Object.hasOwn(task, field) !== Object.hasOwn(snapshot.expectedTask, field)
              || (Object.hasOwn(snapshot.expectedTask, field)
                && JSON.stringify(task[field]) !== JSON.stringify(snapshot.expectedTask[field]))) {
            throw new Error('The task chips changed before the cut could be saved.');
          }
        }
        return parent;
      }
      if (noteConversion) {
        const target = snapshot.containerId === undefined ? parent
          : parent?.type === 'column' ? parent.data?.cards?.find((card: any) => card.id === snapshot.itemId) : null;
        if (!target || !['note', 'document'].includes(target.type)) throw new Error('The note is no longer on this board.');
        return snapshot.containerId === undefined ? target : parent;
      }
      if (snapshot.threadId !== undefined) {
        const host = snapshot.cardId === undefined
          ? supportsAttachedComments(parent) ? parent : null
          : parent?.type === ITEM_TYPES.COLUMN
            ? parent.data?.cards?.find((card: any) => card.id === snapshot.cardId && supportsAttachedComments(card)) : null;
        const threadExists = host?.data?.attachedComments?.some((thread: any) => thread.type === ITEM_TYPES.COMMENT && thread.id === snapshot.threadId);
        if (threadExists) return parent;
        throw new Error('The comment thread is no longer on this board.');
      }
      const target = snapshot.cardId === undefined ? parent
        : parent?.type === 'column' ? parent.data?.cards?.find((card: any) => card.id === snapshot.cardId) : null;
      if (target?.type !== (conversion ? 'column' : 'comment')) {
        throw new Error(conversion ? 'The column is no longer on this board.' : 'The comment thread is no longer on this board.');
      }
      return parent;
    }
  };
}
