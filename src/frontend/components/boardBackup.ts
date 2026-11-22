import { MAX_BOARD_REQUEST_BYTES } from '../../shared/domain/limits';
import { validateImportedItems } from '../../shared/domain/itemValidation';
import { normalizeItemContent } from '../../shared/domain/itemContent';
import {
  convertMilaboardArchive,
  isMilaboardArchive,
  type ArchiveConvertOptions,
  type ConvertedChildBoard,
  type ConvertedCommentPost,
} from '../../shared/domain/milaboardArchive';

export const MAX_BOARD_BACKUP_BYTES = MAX_BOARD_REQUEST_BYTES;

export interface ParsedBoardImport {
  items: any[];
  commentPosts: ConvertedCommentPost[];
  childBoards: ConvertedChildBoard[];
  isArchive: boolean;
  boardCount: number;
  itemCount: number;
}

export const createBoardBackupBlob = (payload: any) => (
  new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
);

export const getBoardBackupFilename = (title: any) => {
  const safeTitle = String(title || 'board')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'board';
  return `${safeTitle}-backup.json`;
};

export const parseBoardImport = (text: any, options?: ArchiveConvertOptions): ParsedBoardImport => {
  const data = JSON.parse(text);
  if (isMilaboardArchive(data)) {
    const converted = convertMilaboardArchive(data, options);
    return {
      items: converted.items,
      commentPosts: converted.commentPosts,
      childBoards: converted.childBoards,
      isArchive: true,
      boardCount: converted.boardCount,
      itemCount: converted.itemCount,
    };
  }
  if (!data || !Array.isArray(data.items)) throw new Error('Invalid backup file.');
  const items = data.items.map(normalizeItemContent);
  if (items.some((item: any) => item === null)) throw new Error('A note or to-do in this backup has invalid content.');
  const validationError = validateImportedItems(items);
  if (validationError) throw new Error(validationError);
  return {
    items,
    commentPosts: [],
    childBoards: [],
    isArchive: false,
    boardCount: 1,
    itemCount: items.length,
  };
};

export const parseBoardBackup = (text: any) => parseBoardImport(text).items;
