import { db } from '../database/connection.js';
import { createBoardRepository } from './board.repository-core.js';

export { createBoardRepository } from './board.repository-core.js';
export const { listBoardItems, getBoardNode, getAncestorRows, countChildren, replaceBoardItems } = createBoardRepository(db);
