import { itemSection, SECTION_CANVAS } from '../../../shared/domain/itemSections';
import { isValidCloneEntityId } from '../boards/cloneIntents';

export const MAX_EXPORT_BOARDS = 100;
export const MAX_EXPORT_ITEMS = 10_000;
export const MAX_EXPORT_DATA_BYTES = 8 * 1024 * 1024;
export const MAX_EXPORT_DEPTH = 64;
export { MAX_EXPORT_OUTPUT_BYTES } from '../../../shared/domain/linearExport';

const exportError = (message: any) => new RangeError(message);
const assertCurrent = (isCurrent: any) => {
  if (typeof isCurrent === 'function' && !isCurrent()) throw new Error('The board changed during export. Start the export again.');
};
const getChildBoardIds = (items: any) => {
  const ids: any[] = [];
  for (const item of Array.isArray(items) ? items : []) {
    if (!item || itemSection(item) !== SECTION_CANVAS) continue;
    if (item.type === 'board') ids.push(item.id);
    if (item.type === 'column') {
      for (const card of Array.isArray(item.data?.cards) ? item.data.cards : []) {
        if (card?.type === 'board') ids.push(card.id);
      }
    }
  }
  return ids;
};

const countBoardData = (board: any) => {
  let items = 0;
  let bytes = 0;
  const addItem = (item: any, includeBytes = true) => {
    if (!item || typeof item !== 'object') return;
    items += 1;
    try {
      if (includeBytes) bytes += new TextEncoder().encode(JSON.stringify(item.data ?? {})).byteLength;
    }
    catch { throw new TypeError('This board contains data that cannot be exported.'); }
    if (item.type === 'column' && Array.isArray(item.data?.cards)) {
      item.data.cards.forEach((card: any) => addItem(card, false));
    }
  };
  for (const item of Array.isArray(board?.items) ? board.items : []) {
    if (itemSection(item) === SECTION_CANVAS) addItem(item);
  }
  return { items, bytes };
};

type ExportBoardSnapshot = {boardId:string,title?:string,items:Record<string, any>[]};
type ExportBoardOptions = {includeSubboards?:boolean,loadBoard?:(boardId:string,options:{signal?:AbortSignal})=>Promise<ExportBoardSnapshot>,signal?:AbortSignal,isCurrent?:()=>boolean};

/** Collect a bounded accessible board subtree. The loader must recheck server access.
*/
export const collectExportBoards = async (root: ExportBoardSnapshot, {
  includeSubboards = false,
  loadBoard,
  signal,
  isCurrent
}: ExportBoardOptions = {}): Promise<{rootBoardId:string,boards:Map<string,ExportBoardSnapshot>}> => {
  if (!root || !isValidCloneEntityId(root.boardId) || !Array.isArray(root.items)) {
    throw new TypeError('The current board is not available for export.');
  }
  if (includeSubboards && typeof loadBoard !== 'function') throw new TypeError('A board loader is required for nested export.');

  const boards = new Map<any, any>();
  const visited = new Set<any>();
  let totalItems = 0;
  let totalBytes = 0;
  const requireCurrent = () => {
    if (signal?.aborted) throw new DOMException('Export cancelled.', 'AbortError');
    assertCurrent(isCurrent);
  };
  const loadChildBoard = async (childBoardId: string) => {
    let child;
    try { child = await loadBoard!(childBoardId, { signal }); }
    catch (error: any) {
      requireCurrent();
      throw new Error('A child board is unavailable or you do not have access. Export stopped.', { cause: error });
    }
    assertCurrent(isCurrent);
    if (!child || child.boardId !== childBoardId) throw new Error('A child board could not be verified. Export stopped.');
    return child;
  };
  const visit = async (board: any, depth: any) => {
    requireCurrent();
    if (!isValidCloneEntityId(board?.boardId)) throw new TypeError('A board reference is invalid. Export stopped.');
    if (depth > MAX_EXPORT_DEPTH) throw exportError(`This export exceeds the ${MAX_EXPORT_DEPTH}-board depth limit.`);
    if (visited.has(board.boardId)) return;
    visited.add(board.boardId);
    if (boards.size >= MAX_EXPORT_BOARDS) throw exportError(`This export exceeds the ${MAX_EXPORT_BOARDS}-board limit.`);
    if (!Array.isArray(board.items)) throw new TypeError('A board has invalid content. Export stopped.');
    const counts = countBoardData(board);
    totalItems += counts.items;
    totalBytes += counts.bytes;
    if (totalItems > MAX_EXPORT_ITEMS) throw exportError(`This export exceeds the ${MAX_EXPORT_ITEMS}-item limit.`);
    if (totalBytes > MAX_EXPORT_DATA_BYTES) throw exportError('This export exceeds the 8 MiB content limit.');
    boards.set(board.boardId, { boardId: board.boardId, title: board.title, items: board.items });
    if (!includeSubboards) return;
    for (const childBoardId of getChildBoardIds(board.items)) {
      if (!isValidCloneEntityId(childBoardId)) throw new TypeError('A child board reference is invalid. Export stopped.');
      if (visited.has(childBoardId)) continue;
      const child = await loadChildBoard(childBoardId);
      await visit(child, depth + 1);
    }
  };
  await visit(root, 1);
  return { rootBoardId: root.boardId, boards };
};
