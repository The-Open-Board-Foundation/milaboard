import { pasteTableClipboard } from '../../shared/domain/tableClipboard';
import { validateTablePasteOperation } from '../../shared/domain/tablePaste';

const fail = (message: any, status = 409) => { throw Object.assign(new Error(message), { status }); };

/** Apply a bounded paste to the server's current top-level or column-card Table. */
export const applyTablePasteOperation = (ctx: any, operation: any, boardId: any, rows: any, { originalItem }: any) => {
  const validationError = validateTablePasteOperation(operation);
  if (validationError) fail(validationError, 400);

  const parent = rows.find((item: any) => item.id === operation.itemId);
  if (!parent) fail('The Table was not found.', 404);
  originalItem(ctx, boardId, parent.id, operation.expectedItemRevision);
  const table = operation.cardId === undefined
    ? parent
    : parent.type === 'column' ? parent.data?.cards?.find((card: any) => card?.id === operation.cardId) : null;
  if (!table || table.type !== 'table') fail('The Table was not found.', 404);

  let nextData;
  try {
    nextData = pasteTableClipboard(table.data, operation.clipboard, operation.destination);
  } catch (error: any) {
    fail(error instanceof Error ? error.message : 'The table clipboard is invalid.', 400);
  }
  if (JSON.stringify(nextData) === JSON.stringify(table.data)) return;

  ctx.tablePasteUndoEffects ||= [];
  ctx.tablePasteUndoEffects.push({ boardId, parentId: parent.id, tableId: table.id,
    beforeData: structuredClone(table.data), afterData: structuredClone(nextData) });
  table.data = nextData;
};

/** Keep paste-added axes on undo while restoring all cell values from before paste. */
export const applyTablePasteUndoSnapshots = (ctx: any, snapshots: any) => {
  for (const effect of ctx.tablePasteUndoEffects || []) {
    const items = snapshots[effect.boardId];
    if (!Array.isArray(items)) fail('The Table paste undo record is invalid.', 409);
    const parent = items.find((item: any) => item.id === effect.parentId);
    const table = effect.tableId === effect.parentId
      ? parent
      : parent?.type === 'column' ? parent.data?.cards?.find((card: any) => card?.id === effect.tableId) : null;
    if (!table || table.type !== 'table' || !effect.beforeData || !effect.afterData) {
      fail('The Table paste undo record is invalid.', 409);
    }
    table.data = {
      ...structuredClone(effect.beforeData),
      rows: structuredClone(effect.afterData.rows),
      columns: structuredClone(effect.afterData.columns)
    };
  }
};
