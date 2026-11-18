import { MAX_ITEM_DATA_BYTES } from './limits';
import { TABLE_CLIPBOARD_TYPE, TABLE_CLIPBOARD_VERSION } from './tableClipboard';

const ID_PATTERN = /^[0-9A-Za-z_-]{1,128}$/;
const isObject = (value: any) => value !== null && typeof value === 'object' && !Array.isArray(value);

export const isTablePasteOperationType = (type: any) => type === 'table.paste';

/** Validate the transport shape. The table clipboard module validates its content when applying it. */
export const validateTablePasteOperation = (operation: any) => {
  if (!isObject(operation) || operation.type !== 'table.paste'
      || Object.keys(operation).some(key => !['type', 'boardId', 'itemId', 'cardId', 'expectedItemRevision', 'destination', 'clipboard'].includes(key))
      || !ID_PATTERN.test(operation.itemId || '')
      || (operation.boardId !== undefined && !ID_PATTERN.test(operation.boardId || ''))
      || (operation.cardId !== undefined && !ID_PATTERN.test(operation.cardId || ''))
      || !Number.isSafeInteger(operation.expectedItemRevision) || operation.expectedItemRevision < 0
      || !isObject(operation.destination)
      || Object.keys(operation.destination).some(key => !['row', 'column', 'endRow', 'endColumn'].includes(key))
      || !['row', 'column', 'endRow', 'endColumn'].every(key => Number.isSafeInteger(operation.destination[key]) && operation.destination[key] >= 0)) {
    return 'The table paste operation is invalid.';
  }
  const clipboard = operation.clipboard;
  if (typeof clipboard === 'string') {
    if (new TextEncoder().encode(clipboard).byteLength > MAX_ITEM_DATA_BYTES) return 'The table clipboard is too large.';
  } else if (isObject(clipboard)) {
    if (Object.keys(clipboard).some(key => !['text', 'internal'].includes(key))
        || typeof clipboard.text !== 'string' || !Object.hasOwn(clipboard, 'internal')
        || clipboard.internal === null
        || new TextEncoder().encode(JSON.stringify(clipboard)).byteLength > MAX_ITEM_DATA_BYTES) return 'The table clipboard is invalid.';
    const internal = clipboard.internal;
    if (!isObject(internal) || internal.type !== TABLE_CLIPBOARD_TYPE || internal.version !== TABLE_CLIPBOARD_VERSION) {
      return 'The table clipboard is invalid.';
    }
  } else return 'The table clipboard is invalid.';
  return null;
};
