import { BOARD_OPERATION_ACK_HEADER, NOTE_PATCH_ACK } from '../../shared/config/boardProtocol';
import { getSessionUser, getCurrentSessionUser } from '../auth/session.service';
import { config } from '../config';
import { db } from '../database/connection';
import { json } from '../http/responses';
import { readJson, safeDecodeURIComponent } from '../http/request';
import { requireProtocolVersion } from '../http/router';
import { applyBoardOperations } from '../boards/operation.service';
import { getBoardPayload } from '../boards/board.service';
import { resolveBoardForUser } from '../boards/access.service';
import { recordBoardView } from '../search/search.repository';
import { validateBoardId } from '../validation';
import { createLogger } from '../utils/logger';

const logger = createLogger('operations');

export async function handleBoardRoutes(request: Request, url: URL) {
  const operationsMatch = url.pathname.match(/^\/api\/boards\/([^/]+)\/operations$/);
  const sharedOperationsMatch = url.pathname.match(/^\/api\/shared-boards\/([^/]+)\/operations$/);
  const match = operationsMatch || sharedOperationsMatch;
  if (match && request.method === 'POST') {
    return applyOperations(request, match, Boolean(sharedOperationsMatch));
  }

  const boardMatch = url.pathname.match(/^\/api\/boards\/([^/]+)$/);

  if (boardMatch) {
    const user = getSessionUser(request);
    if (!user) return json({ error: 'Unauthorized' }, 401);
    const { user_id: userId } = user;
    const decodedBoardId = safeDecodeURIComponent(boardMatch[1]);
    if (decodedBoardId === null) return json({ error: 'Invalid board id encoding.' }, 400);
    const boardIdError = validateBoardId(decodedBoardId);
    if (boardIdError) return json({ error: boardIdError }, 400);
    const stableAccess = resolveBoardForUser(userId, decodedBoardId);
    if (!stableAccess || stableAccess.role !== 'owner') return json({ error: 'Board was not found.' }, 404);

    if (request.method === 'GET') {
      const payload = getBoardPayload(stableAccess.boardId, userId);
      if (!payload) return json({ error: 'Board was not found.' }, 404);
      recordBoardView(db, userId, stableAccess.boardId);
      return json({ ...payload, accessRole: 'owner', sharedBoardId: stableAccess.boardId });
    }

    if (request.method === 'PUT') {
      return json({ error: 'Snapshot writes have been retired. Use versioned operations.' }, 410);
    }

    return json({ error: 'Method not allowed.' }, 405);
  }
}

async function applyOperations(request: Request, match: RegExpMatchArray, shared: boolean) {
  const MAX_REQUEST_BYTES = config.maxBoardRequestBytes;
  const user = getSessionUser(request);
  if (!user) return json({ error: 'Unauthorized' }, 401);
  const protocolError = requireProtocolVersion(request);
  if (protocolError) {
    logger.warn('Operation request rejected', { reason: 'protocol_version', status: protocolError.status });
    return protocolError;
  }
  const parsed = await readJson(request, MAX_REQUEST_BYTES);
  if (parsed.error) {
    logger.warn('Operation request rejected', { reason: 'invalid_request', status: parsed.status });
    return json({ error: parsed.error }, parsed.status);
  }
  if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
  const decoded = safeDecodeURIComponent(match[1]);
  if (decoded === null) return json({ error: 'Invalid board id encoding.' }, 400);
  try {
    return json(applyBoardOperations(user.user_id, decoded, parsed.body, {
      shared, compactNotePatch: request.headers.get(BOARD_OPERATION_ACK_HEADER) === NOTE_PATCH_ACK
    }));
  } catch (error: any) {
    if (error?.status) return json({
      error: error.message, details: error.details,
      ...(typeof error.code === 'string' ? { code: error.code } : {})
    }, error.status);
    throw error;
  }
}
