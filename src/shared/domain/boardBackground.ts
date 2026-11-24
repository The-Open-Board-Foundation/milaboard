const isBackground = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Null clears the override. Omitted fields use the viewer's defaults. */
export function isValidBoardBackground(value: unknown) {
  return value === null || (isBackground(value)
    && Object.keys(value).every((key): boolean => key === 'showGrid' || key === 'color')
    && (value.showGrid === undefined || typeof value.showGrid === 'boolean')
    && (value.color === undefined || value.color === null
      || (typeof value.color === 'string' && /^#[0-9a-f]{6}$/i.test(value.color))));
}

export function isValidBoardBackgroundOperation(operation: unknown) {
  return isBackground(operation)
    && Object.keys(operation).every(key => ['type', 'boardId', 'expectedBoardRevision', 'background'].includes(key))
    && operation.type === 'board.background'
    && typeof operation.boardId === 'string' && /^[0-9A-Za-z_-]{1,128}$/.test(operation.boardId)
    && Number.isSafeInteger(operation.expectedBoardRevision) && typeof operation.expectedBoardRevision === 'number' && operation.expectedBoardRevision >= 0
    && Object.hasOwn(operation, 'background') && isValidBoardBackground(operation.background);
}

export function parseBoardBackground(value: unknown) {
  if (value === null || value === undefined) return null;
  let parsed;
  try { parsed = JSON.parse(value as string); } catch { throw new Error('Stored board background is invalid.'); }
  if (!isValidBoardBackground(parsed)) throw new Error('Stored board background is invalid.');
  return parsed;
}

/** Resolve board overrides against the viewer's default settings. */
export function resolveBoardBackground(background: unknown, defaults: {gridStyle: string, color: string | null}) {
  const value = isValidBoardBackground(background) && isBackground(background) ? background : {};
  return {
    gridStyle: typeof value.showGrid === 'boolean'
      ? (value.showGrid ? 'dots' : 'none')
      : defaults.gridStyle,
    color: typeof value.color === 'string' && /^#[0-9a-f]{6}$/i.test(value.color)
      ? value.color
      : defaults.color
  };
}
