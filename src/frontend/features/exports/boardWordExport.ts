import * as docx from 'docx';
import { cardsByType } from '../../../shared/cards';
import { getBoardTitle } from '../../../shared/domain/containerContent';
import { itemSection, SECTION_CANVAS } from '../../../shared/domain/itemSections';
import { heading, paragraph, MAX_EXPORT_OUTPUT_BYTES } from '../../../shared/domain/linearExport';
import { buildDocx } from './documentDocx';

const orderedCanvasItems = (items: any) => (Array.isArray(items) ? items : [])
  .map((item, index) => ({ item, index }))
  .filter(({ item }: any) => item && itemSection(item) === SECTION_CANVAS)
  .sort((left, right) => ((Number.isFinite(left.item.x) ? left.item.x : 0) - (Number.isFinite(right.item.x) ? right.item.x : 0))
    || ((Number.isFinite(left.item.y) ? left.item.y : 0) - (Number.isFinite(right.item.y) ? right.item.y : 0))
    || left.index - right.index)
  .map(({ item }: any) => item);

const boardTitle = (board: any) => getBoardTitle(board?.title);

function itemBlocks(item: any, boards: any, state: any): unknown[] {
  if (!item || itemSection(item) !== SECTION_CANVAS) return [];
  return cardsByType.get(item.type)?.toWordBlocks?.(item.data || {}, {
    renderChild: child => itemBlocks(child, boards, state),
    renderBoard: label => {
      const child = boards.get(item.id);
      const blocks: unknown[] = [];
      pushBoard(child, boards, blocks, state, label || (!child ? getBoardTitle(item.data?.label) : undefined));
      return blocks;
    }
  }) ?? [];
}

const pushBoard = (board: any, boards: any, blocks: any, state: any, titleOverride?: any) => {
  if (!board) {
    if (titleOverride) blocks.push(heading(titleOverride, 1));
    return;
  }
  if (state.active.has(board.boardId) || state.emitted.has(board.boardId)) {
    blocks.push(heading(titleOverride || boardTitle(board), 1));
    return;
  }
  state.active.add(board.boardId);
  state.emitted.add(board.boardId);
  blocks.push(heading(titleOverride || boardTitle(board), 1));
  for (const item of orderedCanvasItems(board.items)) for (const block of itemBlocks(item, boards, state)) blocks.push(block);
  state.active.delete(board.boardId);
};

/** Build a Word document from the same bounded board map used by linear exports. */
export async function createBoardWordBlob(documentData: any) {
  const { rootBoardId, boards } = documentData || {};
  if (!(boards instanceof Map) || typeof rootBoardId !== 'string' || !boards.has(rootBoardId)) {
    throw new TypeError('Board export data is invalid.');
  }
  const blocks: any[] = [];
  pushBoard(boards.get(rootBoardId), boards, blocks, { active: new Set<any>(), emitted: new Set<any>() });
  const document = buildDocx({ type: 'doc', content: blocks.length ? blocks : [paragraph('')] }, docx, { boardTasks: true });
  const blob = await docx.Packer.toBlob(document);
  if (blob.size > MAX_EXPORT_OUTPUT_BYTES) throw new RangeError('This document exceeds the 10 MiB export limit.');
  return blob;
}
