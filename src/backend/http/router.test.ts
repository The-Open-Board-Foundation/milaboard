import { describe, expect, test } from 'bun:test';
import { handleBoardRoutes } from '../routes/boards.routes';
import { BOARD_OPERATION_PROTOCOL_HEADER, BOARD_OPERATION_PROTOCOL_VERSION } from '../../shared/config/boardProtocol';
import * as apiRoutes from '../../shared/api/routes';
import { requireProtocolVersion } from './router';

describe('router', () => {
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
