import { MAX_BOARD_ITEMS } from './limits';

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const validId = (value: unknown) => typeof value === 'string' && /^[0-9A-Za-z_-]{1,128}$/.test(value);
const hasOnly = (value: unknown, keys: string[]): value is Record<string, unknown> => isObject(value) && Object.keys(value).every(key => keys.includes(key));

const validateTrashDestination = (destination: unknown) => {
  if (!hasOnly(destination, ['boardId', 'section', 'x', 'y', 'containerId', 'position'])) return 'The trash destination has unknown fields.';
  if (!validId(destination.boardId)) return 'The destination board id is invalid.';
  if ((typeof destination.section !== 'string' || !['canvas', 'unsorted'].includes(destination.section))) return 'The destination section is invalid.';
  if (!Number.isFinite(destination.x) || !Number.isFinite(destination.y)) return 'The destination coordinates are invalid.';
  if (destination.containerId !== undefined && !validId(destination.containerId)) return 'The destination column id is invalid.';
  if (destination.position !== undefined
      && (typeof destination.position !== 'number' || !Number.isSafeInteger(destination.position) || destination.position < 0 || destination.position > MAX_BOARD_ITEMS)) {
    return 'The destination position is invalid.';
  }
  return null;
};

export const validateTrashRestoreOperation = (operation: unknown) => {
  if (!isObject(operation) || operation.type !== 'item.restoreTo') return 'The trash restore operation is invalid.';
  if (!hasOnly(operation, ['type', 'trashItemId', 'boardId', 'destination'])) return 'The trash restore operation has unknown fields.';
  if (!validId(operation.trashItemId)) return 'The trash item id is invalid.';
  if (operation.boardId !== undefined && !validId(operation.boardId)) return 'The source board id is invalid.';
  return validateTrashDestination(operation.destination);
};
