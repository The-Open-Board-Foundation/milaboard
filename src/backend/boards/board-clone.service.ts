import { db } from '../database/connection';
import { getBoardAccess } from './access.service';
import { loadOwnerBoardGraph } from './board-graph.repository';
import { inspectBoardSubtrees, MAX_CLONE_SUBTREE_BOARDS } from './board-clone';

const fail = (message: any, status = 409) => { throw Object.assign(new Error(message), { status }); };
const isObject = (value: any) => value !== null && typeof value === 'object' && !Array.isArray(value);

export const createCloneManifest = db.transaction((actorUserId, destinationStableId, body) => {
  if (!isObject(body) || !Array.isArray(body.sources) || body.sources.length < 1
      || body.sources.length > MAX_CLONE_SUBTREE_BOARDS) fail('Invalid clone manifest.', 400);
  const destinationAccess: any = getBoardAccess(actorUserId, destinationStableId);
  if (!destinationAccess || !['owner', 'editor'].includes(destinationAccess.role)) fail('Board was not found.', 404);
  if (destinationAccess.readOnly || destinationAccess.trashed) fail('This board is in trash and cannot be changed.', 403);
  const ownerUserId = destinationAccess.ownerId;
  const graph = loadOwnerBoardGraph(db, ownerUserId);
  const { boards, items } = graph;
  const rootBoardIds: any[] = [];
  const sourceRecords: any[] = [];
  const seen = new Set<any>();
  for (const source of body.sources) {
    if (!isObject(source) || typeof source.boardId !== 'string' || !source.boardId
        || !['owner', 'shared'].includes(source.namespace)) fail('Invalid clone manifest.', 400);
    if (source.namespace === 'owner' && actorUserId !== ownerUserId) fail('Board was not found.', 404);
    const boardId = source.boardId;
    if (seen.has(boardId)) fail('Invalid clone manifest.', 400);
    seen.add(boardId);
    const sourceAccess = getBoardAccess(actorUserId, boardId);
    const sourceBoard = boards.get(boardId);
    if (!sourceAccess || sourceAccess.ownerId !== ownerUserId || sourceBoard?.id !== boardId || sourceBoard.kind !== 'board'
        || sourceAccess.readOnly || sourceAccess.trashed) fail('A source board cannot be copied.', 403);
    rootBoardIds.push(boardId);
    sourceRecords.push({ requestedBoardId: source.boardId, namespace: source.namespace, boardId });
  }

  const traversal = inspectBoardSubtrees({
    rootBoardIds,
    boards,
    itemsByBoard: items,
    readAccess: (boardId: any) => {
      const access = getBoardAccess(actorUserId, boardId);
      return Boolean(access && access.ownerId === ownerUserId && !access.readOnly && !access.trashed);
    }
  });
  return {
    ownerUserId,
    sources: sourceRecords,
    revisions: Object.fromEntries(traversal.sourceRevisions),
    counts: traversal.counts
  };
});
