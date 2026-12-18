import { expect, spyOn, test } from 'bun:test';
import { IDBFactory } from 'fake-indexeddb';
import { api } from '../../lib/api';
import { BOARD_OPERATION_PROTOCOL_VERSION } from '../../../shared/config/boardProtocol';
import { boardPayload, session } from './coordinatorFixtures';
import { createCoordinatorCache } from './coordinator/coordinatorCache';
import { createCoordinatorRuntime } from './coordinator/coordinatorTypes';
import { createCoordinatorPersistence } from './coordinator/coordinatorPersistence';
import { createCoordinatorRecoveryWriter, pruneRecoveryArchives, readCoordinatorRecovery } from './coordinatorRecoveryStore';
import { parseRecoveryEnvelope } from './recovery';
import * as archive from './recoveryArchive';

test('evicts only the oldest of nine spare boards and retains required aliases', () => {
  const runtime = createCoordinatorRuntime('', () => {});
  const persistence = createCoordinatorPersistence(runtime, createCoordinatorCache(runtime));
  const required = ['viewed', 'interaction', 'dirty', 'flight', 'captured', 'past', 'future', 'shared:past'];
  const spares = Array.from({ length: 9 }, (_, i) => 'spare' + i);
  for (const key of [...required, ...spares]) {
    runtime.boards.set(key, { stableId: key.replace('shared:', ''), requestId: key });
    runtime.recentBoards.add(key);
  }
  runtime.state.viewedBoardKey = 'viewed';
  runtime.interactionOwners.set('token', { boardKey: 'interaction' });
  runtime.dirtyBoardIds.add('dirty');
  runtime.state.flight = { root: 'flight', captured: { captured: [] }, body: {} };
  runtime.past.push({ root: 'past', boardIds: ['past'] });
  runtime.future.push({ root: 'future', boardIds: ['future'] });
  persistence.trimBoardCache();
  expect([...runtime.boards.keys()]).toEqual([...required, ...spares.slice(1)]);
  expect([...runtime.recentBoards]).toEqual([...runtime.boards.keys()]);
});

test('coalesces queued archives without marking C durable when A finishes', async () => {
  const calls: string[] = [];
  const first = Promise.withResolvers<boolean>();
  const last = Promise.withResolvers<boolean>();
  const started = Promise.withResolvers<void>();
  const writingLast = Promise.withResolvers<void>();
  const run = spyOn(archive, 'runRecoveryArchiveWork').mockImplementation(async work => {
    if (!('record' in work)) throw new Error('Unexpected pruning');
    calls.push(work.record.raw);
    if (calls.length === 1) { started.resolve(); return first.promise; }
    writingLast.resolve();
    return last.promise;
  });
  const writer = createCoordinatorRecoveryWriter({ actor: 'writer', storageKey: 'test', runtimeId: 'tab', emit() {} });
  try {
    writer.write('A', true);
    await started.promise;
    writer.write('B', true);
    writer.write('C', true);
    first.resolve(true);
    await writingLast.promise;
    expect(writer.latestIsDurable).toBe(false);
    last.resolve(true);
    await writer.waitForRecoveryArchive();
    expect(writer.latestIsDurable).toBe(true);
    expect(calls).toEqual(['A', 'C']);
  } finally {
    first.resolve(true);
    last.resolve(true);
    run.mockRestore();
  }
});

test('silently retires stale sessions and prunes only acknowledged archives for the current actor', async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: new IDBFactory() });
  const client = session('active');
  const get = spyOn(api, 'get').mockResolvedValue({ boardOperationProtocol: BOARD_OPERATION_PROTOCOL_VERSION });
  const post = spyOn(api, 'post').mockRejectedValue(Object.assign(new Error('Conflict'), { status: 409 }));
  try {
    const { store } = client;
    store.registerBoard('root', boardPayload(), true);
    const clean = JSON.parse(client.raw());
    const key = readCoordinatorRecovery('active').storageKey;
    sessionStorage.setItem(key, JSON.stringify({ ...clean, status: 'conflict' }));
    expect(readCoordinatorRecovery('active')).toMatchObject({ recoveryInvalid: false, saved: null, parsedSaved: { error: null } });
    expect(sessionStorage.getItem(key)).toBeNull();
    store.start();
    store.observeBoard('root', boardPayload('pending').items);
    for (let i = 0; i < 12; i++) store.registerBoard('b' + i, boardPayload('a', 'b', 1, 'b' + i), true);
    expect(store.getBoard('b0')).toBeNull();
    expect(store.getBoard('b11')).not.toBeNull();
    expect(client.open().getBoard('root').items).toEqual(boardPayload('pending').items);
    await store.flush();
    const saved = JSON.parse(client.raw());
    const mutationId = saved.flight.body.mutationId;
    const later = structuredClone(saved);
    later.boards[0][1].desired = boardPayload('later').items;
    const followup = structuredClone(saved);
    followup.flight.deferredPositionFollowup = { rootBoardId: 'root', sourceMutationId: mutationId, sealed: true,
      positions: [{ id: 'note', expectedX: 0, expectedY: 0, x: 2, y: 3 }] };
    for (const [runtimeId, value] of Object.entries({ clean, saved, later, followup, unreadable: '{', other: saved })) {
      const raw = typeof value === 'string' ? value : JSON.stringify(value);
      if (runtimeId !== 'unreadable') expect(parseRecoveryEnvelope(raw).error).toBeNull();
      await archive.writeRecoveryArchive({ actorId: runtimeId === 'other' ? 'other' : 'archive', runtimeId, raw,
        generation: 1, updatedAt: new Date().toISOString() });
    }
    await pruneRecoveryArchives('archive', [mutationId]);
    expect((await archive.listRecoveryArchives('archive')).map((record: any) => record.runtimeId).sort())
      .toEqual(['followup', 'later', 'unreadable']);
    expect(await archive.listRecoveryArchives('other')).toMatchObject([{ runtimeId: 'other' }]);
  } finally {
    client.close();
    get.mockRestore();
    post.mockRestore();
    if (previous) Object.defineProperty(globalThis, 'indexedDB', previous);
    else Reflect.deleteProperty(globalThis, 'indexedDB');
  }
});
