import { BOARD_ITEM_TYPE_SET } from '../shared/domain/itemTypes';
import { MAX_BOARD_DATA_BYTES, MAX_BOARD_ITEMS, MAX_ITEM_DATA_BYTES } from '../shared/domain/limits';

export { MAX_BOARD_DATA_BYTES, MAX_BOARD_ITEMS, MAX_ITEM_DATA_BYTES };
export const MAX_BOARD_ID_LENGTH = 128;

export const validateEmail = (value: any) => {
  const email = String(value || '').trim();
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return 'Enter a valid email address.';
  }
  return null;
};

export const validateFirstName = (value: any) => {
  const firstName = String(value || '').trim();
  if (!firstName) return 'First name is required.';
  if (firstName.length > 50) return 'First name must be 50 characters or fewer.';
  return null;
};

const isPlainObject = (value: any) => (
  value !== null && typeof value === 'object' && !Array.isArray(value)
);

export const validateBoardId = (boardId: any) => {
  if (typeof boardId !== 'string' || !boardId || boardId.length > MAX_BOARD_ID_LENGTH) return 'Invalid board id.';
  for (let index = 0; index < boardId.length; index += 1) {
    if (boardId.charCodeAt(index) <= 0x1f) return 'Invalid board id.';
  }
  return null;
};

export const validateBoardItems = (items: any, itemDataBytes?: (item: any) => number) => {
  if (!Array.isArray(items)) return 'Expected { items: [...] }';
  if (items.length > MAX_BOARD_ITEMS) return `A board may contain at most ${MAX_BOARD_ITEMS} items.`;

  const ids = new Set<any>();
  let totalDataBytes = 0;
  for (const item of items) {
    if (!isPlainObject(item)) return 'Every item must be an object.';
    if (typeof item.id !== 'string' || !/^[0-9A-Za-z_-]{1,128}$/.test(item.id)) {
      return 'Every item must have a valid id.';
    }
    if (ids.has(item.id)) return `Duplicate item id: ${item.id}`;
    ids.add(item.id);
    if (!BOARD_ITEM_TYPE_SET.has(item.type)) return `Unsupported item type: ${String(item.type)}`;
    if (!Number.isFinite(item.x) || !Number.isFinite(item.y)) return `Item ${item.id} has invalid coordinates.`;
    if (!isPlainObject(item.data)) return `Item ${item.id} must have an object data field.`;
    const dataBytes = itemDataBytes ? itemDataBytes(item) : Buffer.byteLength(JSON.stringify(item.data), 'utf8');
    if (dataBytes > MAX_ITEM_DATA_BYTES) {
      return `Item ${item.id} contains too much data.`;
    }
    totalDataBytes += dataBytes;
    if (totalDataBytes > MAX_BOARD_DATA_BYTES) return 'Board item data is too large.';
  }
  return null;
};
