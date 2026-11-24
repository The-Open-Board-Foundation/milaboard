import { parseBoardColorPalette } from './boardDefaultColorPalette';

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const idPattern = /^[0-9A-Za-z_-]{1,128}$/;

export const COLUMN_CONVERSION_OPERATION = 'column.convertToBoard';

export const validateColumnConversion = (operation: unknown) => {
  if (!isObject(operation) || operation.type !== COLUMN_CONVERSION_OPERATION
      || Object.keys(operation).some(key => !['type', 'boardId', 'itemId', 'expectedItemRevision', 'colorSelection', 'boardPaletteJson'].includes(key))
      || typeof operation.itemId !== 'string' || !idPattern.test(operation.itemId)
      || (operation.boardId !== undefined && (typeof operation.boardId !== 'string' || !idPattern.test(operation.boardId)))
      || !Number.isSafeInteger(operation.expectedItemRevision) || typeof operation.expectedItemRevision !== 'number' || operation.expectedItemRevision < 0) {
    return 'Invalid column conversion.';
  }
  if (operation.colorSelection !== undefined) {
    const selection = operation.colorSelection;
    if (!isObject(selection)
        || Object.keys(selection).some(key => !['color', 'secondaryColor', 'autoColorIndex'].includes(key))
        || typeof selection.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(selection.color)
        || (selection.secondaryColor !== undefined && selection.secondaryColor !== null
          && (typeof selection.secondaryColor !== 'string' || !/^#[0-9a-f]{6}$/i.test(selection.secondaryColor)))
        || !Number.isInteger(selection.autoColorIndex) || typeof selection.autoColorIndex !== 'number' || selection.autoColorIndex < 0 || selection.autoColorIndex >= 100) {
      return 'Invalid column color selection.';
    }
  }
  if (operation.boardPaletteJson !== undefined && !parseBoardColorPalette(operation.boardPaletteJson)) return 'Invalid Column palette.';
  return null;
};
