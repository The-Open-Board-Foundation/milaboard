import { isCommentOperationType, validateCommentOperation } from '../../../shared/domain/commentOperations.js';
import { COLUMN_CONVERSION_OPERATION, validateColumnConversion } from '../../../shared/domain/columnConversion.js';

const NOTE_CONVERSION_OPERATION = 'note.convertType';
const validateNoteConversion = operation => {
  if (!operation || operation.type !== NOTE_CONVERSION_OPERATION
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

/** Server-owned changes use the same save queue and exact-request recovery. */
export function prepareServerItemCommand(command) {
  const conversion = command?.type === COLUMN_CONVERSION_OPERATION;
  const noteConversion = command?.type === NOTE_CONVERSION_OPERATION;
  if (!conversion && !noteConversion && !isCommentOperationType(command?.type)) throw new Error('Invalid item command.');
  const allowed = conversion
    ? ['type', 'itemId']
    : noteConversion ? ['type', 'itemId', 'containerId', 'targetType']
    : ['type', 'itemId', 'cardId', 'threadId', 'messageId', 'content'];
  if (Object.keys(command).some(key => !allowed.includes(key))) throw new Error('The item command contains unsupported fields.');
  const snapshot = structuredClone(command);
  const validate = conversion ? validateColumnConversion : noteConversion ? validateNoteConversion : validateCommentOperation;
  const error = validate(noteConversion
    ? { type: snapshot.type, id: snapshot.itemId, containerId: snapshot.containerId, targetType: snapshot.targetType, expectedItemRevision: 0 }
    : { ...snapshot, expectedItemRevision: 0 });
  if (error) throw new Error(error);
  return {
    snapshot,
    validate,
    locksBoard: conversion || noteConversion,
    target(items) {
      const parent = items.find(item => item.id === (noteConversion && snapshot.containerId ? snapshot.containerId : snapshot.itemId));
      if (noteConversion) {
        const target = snapshot.containerId === undefined ? parent
          : parent?.type === 'column' ? parent.data?.cards?.find(card => card.id === snapshot.itemId) : null;
        if (!target || !['note', 'document'].includes(target.type)) throw new Error('The note is no longer on this board.');
        return snapshot.containerId === undefined ? target : parent;
      }
      if (snapshot.threadId !== undefined) {
        const link = snapshot.cardId === undefined
          ? parent?.type === 'link' ? parent : null
          : parent?.type === 'column'
            ? parent.data?.cards?.find(card => card.id === snapshot.cardId && card.type === 'link') : null;
        const threadExists = link?.data?.attachedComments?.some(thread => thread.type === 'comment' && thread.id === snapshot.threadId);
        if (threadExists) return parent;
        throw new Error('The comment thread is no longer on this board.');
      }
      const target = snapshot.cardId === undefined ? parent
        : parent?.type === 'column' ? parent.data?.cards?.find(card => card.id === snapshot.cardId) : null;
      if (target?.type !== (conversion ? 'column' : 'comment')) {
        throw new Error(conversion ? 'The column is no longer on this board.' : 'The comment thread is no longer on this board.');
      }
      return parent;
    }
  };
}
