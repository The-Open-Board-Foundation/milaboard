import { cardsByType } from '../../../shared/cards';
import { getBoardTitle } from '../../../shared/domain/containerContent';
import { itemSection, SECTION_CANVAS } from '../../../shared/domain/itemSections';
import { evaluateTableFormulas } from '../../../cards/table/tableFormulaEngine';
import { clean, markdownHeading, ensureOutputSize, joinWithinLimit } from '../../../shared/domain/linearExport';

const boardTitle = (board: any) => clean(getBoardTitle(board?.title));
const orderItems = (items: any) => (Array.isArray(items) ? items : [])
  .map((item, index) => ({ item, index }))
  .filter(({ item }: any) => item && itemSection(item) === SECTION_CANVAS)
  .sort((left, right) => {
    const xDelta = (Number.isFinite(left.item.x) ? left.item.x : 0) - (Number.isFinite(right.item.x) ? right.item.x : 0);
    const yDelta = (Number.isFinite(left.item.y) ? left.item.y : 0) - (Number.isFinite(right.item.y) ? right.item.y : 0);
    return xDelta || yDelta || left.index - right.index;
  })
  .map(({ item }: any) => item);

const renderBoard = (board: any, boards: any, format: any, state: any, titleOverride?: any) => {
  if (!board) return '';
  const title = clean(titleOverride) || boardTitle(board);
  if (state.active.has(board.boardId) || state.emitted.has(board.boardId)) {
    return format === 'markdown' ? markdownHeading(title, 1) : title;
  }
  state.active.add(board.boardId);
  state.emitted.add(board.boardId);
  const parts = [
    format === 'markdown' ? markdownHeading(title, 1) : title,
  ];
  for (const item of orderItems(board.items)) {
    const rendered = renderItem(item, boards, format, state);
    if (rendered) parts.push(rendered);
  }
  state.active.delete(board.boardId);
  return ensureOutputSize(joinWithinLimit(parts.filter(Boolean)));
};

function renderItem(item: any, boards: any, format: any, state: any): string {
  if (!item || itemSection(item) !== SECTION_CANVAS) return '';
  return cardsByType.get(item.type)?.toLinearExport?.(item.data || {}, {
    format,
    evaluateFormulas: evaluateTableFormulas,
    renderChild: child => renderItem(child, boards, format, state),
    renderBoard: label => {
      const child = boards.get(item.id);
      return child ? renderBoard(child, boards, format, state, label) : undefined;
    }
  }) ?? '';
}

/** Serialize a board map using canonical item content. Does not mutate its input. */
export const serializeBoardDocument = ({ rootBoardId, boards }: any, format: any) => {
  if (format !== 'markdown' && format !== 'text') throw new TypeError('Export format must be markdown or text.');
  if (!(boards instanceof Map) || typeof rootBoardId !== 'string') throw new TypeError('Board export data is invalid.');
  const root = boards.get(rootBoardId);
  if (!root) throw new TypeError('The current board is not available for export.');
  const output = renderBoard(root, boards, format, { active: new Set<any>(), emitted: new Set<any>() }).trim();
  const document = `${output}\n`;
  return ensureOutputSize(document);
};
