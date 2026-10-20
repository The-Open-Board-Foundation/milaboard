const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const idPattern = /^[0-9A-Za-z_-]{1,128}$/;

export const COLUMN_CONVERSION_OPERATION = 'column.convertToBoard';

export const validateColumnConversion = operation => {
  if (!isObject(operation) || operation.type !== COLUMN_CONVERSION_OPERATION
      || Object.keys(operation).some(key => !['type', 'boardId', 'itemId', 'expectedItemRevision'].includes(key))
      || typeof operation.itemId !== 'string' || !idPattern.test(operation.itemId)
      || (operation.boardId !== undefined && (typeof operation.boardId !== 'string' || !idPattern.test(operation.boardId)))
      || !Number.isSafeInteger(operation.expectedItemRevision) || operation.expectedItemRevision < 0) {
    return 'Invalid column conversion.';
  }
  return null;
};
