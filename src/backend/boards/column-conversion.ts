import { createBoardData, storedContainerTitle } from '../../shared/domain/containerContent';
import { validateColumnConversion } from '../../shared/domain/columnConversion';
import { SECTION_UNSORTED, itemSection } from '../../shared/domain/itemSections';
import { resolveLabelLocale } from '../../shared/domain/labelColor';
import { selectBoardAutoColor } from '../../shared/domain/boardAutoColor';
import { normalizeSettings } from '../../shared/domain/settings';
import { getEffectiveBoardColorPalette, getRandomStoredBoardColorPalette } from '../../shared/domain/boardDefaultColorPalette';
import { isColumnContainer } from './container-mode';
import { promoteColumnIdentity } from './entity-ids.repository';

const fail = (message: any, status = 409) => { throw Object.assign(new Error(message), { status }); };

// The caller has already checked write access and the parent board revision.
// Only server content determines the destination ID and cards. No client snapshot
// participates in this move. Persistence and identity promotion share a transaction.
function prepareColumnIdentity(db: any, ctx: any, previousContainer: any, column: any, boardId: any, getAccess: any) {
  if (previousContainer) {
    const access = getAccess(ctx.actor, column.id);
    if (!isColumnContainer(previousContainer) || previousContainer.parentBoardId !== boardId
        || (ctx.items.get(column.id)?.length ?? 0) !== 0) fail('The container has changed.');
    if (!access || access.ownerId !== ctx.owner || access.trashed || !['owner', 'editor'].includes(access.role)) {
      fail('You cannot convert this column.', 403);
    }
  } else {
    promoteColumnIdentity(db, ctx.owner, column.id);
    ctx.promotedContainerIds.add(column.id);
  }
}

function selectConvertedBoardColor(db: any, ctx: any, operation: any, boardId: any, rows: any, column: any, label: any) {
  const user = db.query('SELECT settings_json FROM users WHERE id = ?').get(ctx.actor);
  let settings;
  try { settings = JSON.parse(user?.settings_json || '{}'); } catch {
    // Use normalized default settings when stored settings are invalid.
  }
  const locale = resolveLabelLocale(normalizeSettings(settings).user.localization.language);
  const visibleItems = rows.filter((item: any) => item.id !== column.id);
  const selection = operation.colorSelection || selectBoardAutoColor({
    title: label, locale, createdAt: ctx.boards.get(boardId)?.created_at,
    palette: getEffectiveBoardColorPalette(ctx.boards.get(boardId)?.default_color_palette_json, ctx.boards.get(boardId)?.created_at),
    items: visibleItems
  });
  return selection;
}

export const applyColumnConversion = (db: any, ctx: any, operation: any, boardId: any, rows: any, { originalItem, getAccess }: any) => {
  const error = validateColumnConversion(operation);
  if (error) fail(error, 400);
  const column = originalItem(ctx, boardId, operation.itemId, operation.expectedItemRevision);
  if (column.type !== 'column') fail('Only a column can be converted.', 400);
  const index = rows.findIndex((item: any) => item.id === column.id);
  if (index < 0) fail('The column is no longer available.');

  const previousContainer = ctx.boards.get(column.id);
  prepareColumnIdentity(db, ctx, previousContainer, column, boardId, getAccess);
  const label = storedContainerTitle(column.data.title);
  const data = { ...createBoardData(), label };
  const selection = selectConvertedBoardColor(db, ctx, operation, boardId, rows, column, label);
  data.color = selection.color;
  data.autoColorIndex = selection.autoColorIndex;
  if (selection.secondaryColor) data.secondaryColor = selection.secondaryColor;
  // Keep identity metadata and the position lock, but not column dimensions.
  for (const key of ['createdAt', 'locked']) {
    if (Object.hasOwn(column.data, key)) (data as Record<string, unknown>)[key] = column.data[key];
  }
  rows[index] = { id: column.id, type: 'board', x: column.x, y: column.y,
    section: itemSection(column), data };
  ctx.boards.set(column.id, { ...previousContainer, id: column.id, kind: 'board', container_mode: 'board',
    title: label, parentBoardId: boardId, revision: previousContainer?.revision ?? 0, trashed_at: null,
    default_color_palette_json: previousContainer?.default_color_palette_json
      ?? operation.boardPaletteJson ?? getRandomStoredBoardColorPalette() });
  ctx.items.set(column.id, (column.data.cards || []).map((card: any) => ({
    ...structuredClone(card), x: 0, y: 0, section: SECTION_UNSORTED
  })));
  ctx.writableBoards.add(column.id);
  ctx.writableItems.add(column.id);
  ctx.touched.add(column.id);
};
