import { stageDisjointNoteEdits } from './coordinatorState';
import { expect, spyOn, test } from 'bun:test';
import { BOARD_OPERATION_PROTOCOL_VERSION } from '../../../shared/config/boardProtocol';
import { boardPath, configPath } from '../../../shared/api/routes';
import { api } from '../../lib/api';
import { boardPayload, session } from './coordinatorFixtures';

for (const scenario of ['merge', 'overlap', 'second stale', 'other conflict']) {
  test(`concurrent note edits: ${scenario}`, async () => {
    const client = session('actor');
    const { store } = client;
    const remote = boardPayload(scenario === 'overlap' ? 'remote' : 'alpha', 'saved', 2);
    const reads: string[] = [];
    const writes: any[] = [];
    const get = spyOn(api, 'get').mockImplementation(async path => {
      if (path === configPath) return { boardOperationProtocol: BOARD_OPERATION_PROTOCOL_VERSION };
      reads.push(path);
      return remote;
    });
    const post = spyOn(api, 'post').mockImplementation(async (_, body: any) => {
      writes.push(structuredClone(body));
      if (writes.length === 2 && scenario === 'merge') return {
        ...body, boardId: 'root', boards: [boardPayload('local', 'saved', 3)], revision: 3, inverseOperations: []
      };
      throw Object.assign(new Error('Conflict'), { status: 409,
        code: scenario === 'other conflict' || writes.length > 2 ? 'OTHER' : 'STALE_BOARD_REVISION' });
    });
    try {
      store.start();
      store.registerBoard('root', boardPayload(), true);
      store.observeBoard('root', boardPayload('local').items);
      await store.flush();
      expect(writes[0]).toMatchObject({ baseRevision: 1, operations: [{ expectedItemRevision: 1 }] });
      expect(store.status).toBe(scenario === 'merge' ? 'saved' : 'conflict');
      if (scenario === 'other conflict') {
        expect(reads).toEqual([]);
        expect(writes).toHaveLength(1);
      } else if (scenario === 'overlap') {
        expect(writes).toHaveLength(1);
        expect(store.getRecoveryNotes('root')).toMatchObject([{ local: 'local middle omega', saved: 'remote middle saved' }]);
        expect(client.open().getBoard('root').items).toEqual(boardPayload('local').items);
      } else {
        expect(reads[0]).toBe(boardPath('root'));
        expect(writes).toHaveLength(2);
        expect(writes[1].mutationId).toMatch(/^epoch:.+$/);
        expect(writes[1].mutationId).not.toBe(writes[0].mutationId);
        expect(writes[1]).toMatchObject({ baseRevision: 2, boardRevisions: { root: 2 }, operations: [
          { type: 'item.patch', expectedItemRevision: 2, changes: { data: boardPayload('local', 'saved').items[0].data } }
        ] });
        expect(store.getBoard('root').items[0].data).toEqual(boardPayload('local', 'saved').items[0].data);
      }
    } finally {
      client.close();
      post.mockRestore();
      get.mockRestore();
    }
  });
}

test('combines separate Unicode edits within one marked text run', () => {
  const items = (text: string, revision: number) => boardPayload(text, 'end', revision).items.map(item => ({
    ...item, type: 'note' as const
  }));
  const result = stageDisjointNoteEdits(items('A🌍 middle B', 1), items('X🌍 middle B', 1), items('A🌍 middle Y', 2));
  expect(result).toEqual(items('X🌍 middle Y', 2));
  expect(stageDisjointNoteEdits(items('A🌍 middle B', 1), items('X🌍 middle B', 1), items('Y🌍 middle B', 2))).toBeNull();
});
