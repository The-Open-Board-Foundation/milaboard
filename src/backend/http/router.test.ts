import { describe, expect, test } from 'bun:test';
import { handleAccountRoutes } from '../routes/account.routes';
import { handleNotificationRoutes } from '../routes/notifications.routes';
import { handleSearchRoutes } from '../routes/search.routes';
import { handleSharingRoutes } from '../routes/sharing.routes';
import { handleBoardRoutes } from '../routes/boards.routes';
import { BOARD_OPERATION_PROTOCOL_HEADER, BOARD_OPERATION_PROTOCOL_VERSION } from '../../shared/config/boardProtocol';
import * as apiRoutes from '../../shared/api/routes';
import { createRouter, requireProtocolVersion } from './router';

describe('router', () => {
  test('distinguishes unknown paths from unsupported methods', async () => {
    const router = createRouter();
    router.register('GET', /^\/api\/example$/, () => new Response('ok'));
    expect((await router.handle(new Request('http://localhost/api/example'))).status).toBe(200);
    expect((await router.handle(new Request('http://localhost/api/example', { method: 'POST' }))).status).toBe(405);
    expect((await router.handle(new Request('http://localhost/api/missing'))).status).toBe(404);
  });

  test('dispatches protected API paths to their route handlers', async () => {
    const routes = [
      [handleBoardRoutes, 'GET', apiRoutes.boardPath('board')],
      [handleAccountRoutes, 'GET', apiRoutes.quickNotesPath, apiRoutes.accountProfilePhotoPath],
      [handleAccountRoutes, 'POST', apiRoutes.quickNoteTransferPath('note')],
      [handleSearchRoutes, 'GET', apiRoutes.searchPath, apiRoutes.searchMatchesPath, apiRoutes.searchPeoplePath,
        apiRoutes.boardLinkCandidatesPath, apiRoutes.boardLinkMetadataPath],
      [handleNotificationRoutes, 'GET', apiRoutes.notificationsPath],
      [handleNotificationRoutes, 'POST', apiRoutes.notificationsReadPath, apiRoutes.notificationsRevalidatePath],
      [handleSharingRoutes, 'GET', apiRoutes.boardMembersPath('board')],
      [handleSharingRoutes, 'DELETE', apiRoutes.boardMemberPath('board', 'user'),
        apiRoutes.boardAccessEntryPath('board', 'invites', 'invite')]
    ] as const;
    for (const [dispatch, method, ...paths] of routes) {
      for (const path of paths) {
        const url = new URL(path, 'http://localhost');
        const response = await dispatch(new Request(url, { method }), url, () => false);
        expect(response?.status, path).toBe(401);
      }
    }
  });

  test('rejects an unsupported protocol version', () => {
    expect(requireProtocolVersion(new Request('http://localhost'))?.status).toBe(426);
    expect(requireProtocolVersion(new Request('http://localhost', {
      headers: { [BOARD_OPERATION_PROTOCOL_HEADER]: String(BOARD_OPERATION_PROTOCOL_VERSION) }
    }))).toBeUndefined();
  });

  test('dispatches owner and shared operation requests to authentication', async () => {
    for (const shared of [false, true]) {
      const url = new URL(apiRoutes.boardOperationsPath(shared, 'board'), 'http://localhost');
      const response = await handleBoardRoutes(new Request(url, { method: 'POST' }), url);
      expect(response?.status).toBe(401);
      expect(await response!.json()).toEqual({ error: 'Unauthorized' });
      expect(await handleBoardRoutes(new Request(url), url)).toBeUndefined();
    }
  });
});
