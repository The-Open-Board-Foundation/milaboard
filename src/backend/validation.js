const ALLOWED_ITEM_TYPES = new Set(['arrow', 'board', 'column', 'draw', 'note', 'shortcut']);

export const MAX_BOARD_ITEMS = 5_000;
export const MAX_ITEM_DATA_BYTES = 256_000;
export const MAX_BOARD_ID_LENGTH = 128;

const isPlainObject = (value) => (
  value !== null && typeof value === 'object' && !Array.isArray(value)
);

export const validateBoardId = (boardId) => {
  if (!boardId || boardId.length > MAX_BOARD_ID_LENGTH || /[\u0000-\u001f]/.test(boardId)) {
    return 'Invalid board id.';
  }
  return null;
};

export const validateBoardItems = (items) => {
  if (!Array.isArray(items)) return 'Expected { items: [...] }';
  if (items.length > MAX_BOARD_ITEMS) return `A board may contain at most ${MAX_BOARD_ITEMS} items.`;

  const ids = new Set();
  for (const item of items) {
    if (!isPlainObject(item)) return 'Every item must be an object.';
    if (typeof item.id !== 'string' || !/^[0-9A-Za-z_-]{1,128}$/.test(item.id)) {
      return 'Every item must have a valid id.';
    }
    if (ids.has(item.id)) return `Duplicate item id: ${item.id}`;
    ids.add(item.id);
    if (!ALLOWED_ITEM_TYPES.has(item.type)) return `Unsupported item type: ${String(item.type)}`;
    if (!Number.isFinite(item.x) || !Number.isFinite(item.y)) return `Item ${item.id} has invalid coordinates.`;
    if (!isPlainObject(item.data)) return `Item ${item.id} must have an object data field.`;
    if (Buffer.byteLength(JSON.stringify(item.data), 'utf8') > MAX_ITEM_DATA_BYTES) {
      return `Item ${item.id} contains too much data.`;
    }
  }
  return null;
};
