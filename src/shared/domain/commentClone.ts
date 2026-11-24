import { MAX_BOARD_ITEMS } from './limits';

const COMMENT_CLONE_ID_PATTERN = /^[0-9A-Za-z_-]{1,128}$/;
const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const hasOnlyKeys = (value: Record<string, unknown>, keys: Set<string>) => Object.keys(value).every(key => keys.has(key));
const validId = (value: unknown): value is string => typeof value === 'string' && COMMENT_CLONE_ID_PATTERN.test(value);

/** Validate the exact server-trusted comment-copy command DTO. */
export const validateCommentCloneOperation = (operation: unknown) => {
  if (!isObject(operation) || operation.type !== 'comments.clone'
      || !hasOnlyKeys(operation, new Set<string>(['type', 'boardId', 'sources', 'sourceRevisions']))) {
    return 'Invalid comment copy operation.';
  }
  if (operation.boardId !== undefined && !validId(operation.boardId)) return 'Invalid comment copy board id.';
  if (!Array.isArray(operation.sources) || !operation.sources.length || operation.sources.length > MAX_BOARD_ITEMS) {
    return 'A comment copy operation requires a bounded source list.';
  }
  const newThreadIds = new Set<string>();
  const sourceBoards = new Set<string>();
  for (const source of operation.sources) {
    if (!isObject(source) || !hasOnlyKeys(source, new Set<string>(['sourceBoardId', 'sourceThreadId', 'newThreadId']))
        || !validId(source.sourceBoardId) || !validId(source.sourceThreadId) || !validId(source.newThreadId)
        || newThreadIds.has(source.newThreadId)) return 'Invalid or duplicate comment copy source.';
    newThreadIds.add(source.newThreadId);
    sourceBoards.add(source.sourceBoardId);
  }
  const revisions = operation.sourceRevisions;
  if (!isObject(revisions) || Object.keys(revisions).length !== sourceBoards.size) return 'Invalid comment copy revisions.';
  for (const [boardId, revision] of Object.entries(revisions)) {
    if (!validId(boardId) || !sourceBoards.has(boardId) || !Number.isSafeInteger(revision) || typeof revision !== 'number' || revision < 0) {
      return 'Invalid comment copy revisions.';
    }
  }
  return null;
};
