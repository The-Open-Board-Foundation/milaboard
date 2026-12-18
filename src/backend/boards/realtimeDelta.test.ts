import { afterEach, beforeEach, expect, test } from 'bun:test';
import { createTestWorkspace } from '../test-helpers/testWorkspace';
import { applyBoardOperations, ensureOperationEpoch } from './operation.service';
import { collectBoardDeltas } from './operations/operationProjection';
import { handleRealtimeClose, handleRealtimeOpen, publishBoardChanges } from './realtime';

let workspace: ReturnType<typeof createTestWorkspace>;
let epoch: string;
const sockets: object[] = [];
beforeEach(() => {
  workspace = createTestWorkspace();
  workspace.insertAccount('owner');
  workspace.db.exec("INSERT INTO boards_v2 (id, owner_user_id, kind, title) VALUES ('home', 'owner', 'home', 'Home')");
  workspace.insertBoard('root', 'owner');
  workspace.insertBoard('private', 'owner');
  epoch = ensureOperationEpoch();
});
afterEach(() => {
  for (const socket of sockets.splice(0)) handleRealtimeClose(socket);
  workspace.close();
});

function subscribe(userId: string, acceptsBoardDelta = true) {
  workspace.db.query("INSERT INTO sessions(id,user_id,expires_at) VALUES (?,?,?)")
    .run(userId, userId, new Date(Date.now() + 60000).toISOString());
  const messages: any[] = [];
  const socket = {
    data: { userId, sessionHash: userId, boardId: 'root', requestId: 'root', shared: userId !== 'owner', acceptsBoardDelta },
    send(raw: string) { messages.push(JSON.parse(raw)); return 1; },
    close(code: number) { messages.push({ code }); }
  };
  sockets.push(socket);
  handleRealtimeOpen(socket);
  expect(messages[0]?.type).toBe('snapshot');
  messages.length = 0;
  return () => messages.filter(message => !message.type?.startsWith('presence.'));
}

function note(index: number, text: string) {
  return { id: 'n' + index, type: 'note', section: 'canvas', x: 0, y: 0, position: index, revision: 1, data: { text } };
}
function project(items: any[], moved = false) {
  const prior = items.map(item => ({ ...item, revision: 0, x: moved ? 1 : 0,
    data: { text: 'old' } }));
  const root = (value: unknown) => new Map([['root', value]]);
  return collectBoardDeltas({ beforeBoards: root({ revision: 0 }), boards: root({ revision: 1 }),
    before: root(prior), items: root(items), syncedEffects: [] },
  { operations: items.map(item => ({ type: 'item.patch', itemId: item.id })) }, epoch, new Set(['root']));
}
function commit(items: any[], deltas = project(items)) {
  for (const item of items) {
    workspace.db.query('UPDATE board_items_v2 SET data=?, x=0, revision=1 WHERE id=?').run(JSON.stringify(item.data), item.id);
  }
  workspace.db.exec("UPDATE boards_v2 SET revision=1 WHERE id='root'");
  publishBoardChanges(['root'], [], deltas);
}
for (const reverse of [false, true]) {
  test(`projects shortcut siblings per recipient in ${reverse ? 'reverse' : 'forward'} order`, () => {
    for (const user of ['allowed', 'limited', 'revoked', 'legacy']) {
      workspace.insertAccount(user);
      workspace.insertShare('root', user, 'owner', 'viewer');
    }
    workspace.insertShare('private', 'allowed', 'owner', 'viewer');
    const shortcut = { id: 'shortcut', type: 'shortcut', data: { targetBoardId: 'private' } };
    workspace.insertItem('column', 'root', 'column', { cards: [
      { id: 'child', type: 'note', data: { text: 'old' } }, shortcut
    ] });
    const users = ['owner', 'allowed', 'limited', 'revoked', 'legacy'];
    const feeds = new Map((reverse ? users.reverse() : users).map(user => [user, subscribe(user, user !== 'legacy')]));
    workspace.db.exec("DELETE FROM board_members WHERE user_id='revoked'");
    const result = applyBoardOperations('owner', 'root', { mutationId: epoch + ':edit', baseRevision: 0,
      operations: [{ type: 'item.patch', itemId: 'column', expectedItemRevision: 0, changes: { data: {
        cards: [{ id: 'child', type: 'note', data: { text: 'updated' } }, shortcut]
      } } }] });
    const cards = result.boards[0].items[0].data.cards;
    expect(cards[1]).toEqual(shortcut);
    expect(feeds.get('revoked')!()).toEqual([{ code: 4403 }]);
    const full = feeds.get('legacy')!();
    expect(full).toMatchObject([{ type: 'board.operation', payload: { revision: 1 } }]);
    expect(JSON.stringify(full)).not.toContain('private');
    for (const user of ['owner', 'allowed', 'limited']) {
      const frames = feeds.get(user)!();
      expect(frames).toMatchObject([{ type: 'board.delta', revision: 1, baseRevision: 0 }]);
      const replacements = frames[0].replacements;
      expect(replacements).toHaveLength(1);
      expect(replacements[0].data.cards[0]).toEqual(cards[0]);
      if (user === 'limited') {
        expect(replacements[0].data).toEqual(full[0].payload.items[0].data);
        expect(JSON.stringify(frames)).not.toContain('private');
      } else expect(replacements[0].data.cards).toEqual(cards);
    }
  });
}

for (const boundary of [32, 33, 65536, 65537, 'placement', 'epoch', 'base', 'legacy']) {
  test(`delivers a complete frame at boundary ${boundary}`, () => {
    workspace.insertAccount('viewer');
    workspace.insertShare('root', 'viewer', 'owner', 'viewer');
    const count = boundary === 32 || boundary === 33 ? boundary : 1;
    const items = Array.from({ length: count }, (_, index) => note(index, 'é'));
    for (const item of items) {
      workspace.insertItem(item.id, 'root', item.type, { text: 'old' });
      workspace.db.query('UPDATE board_items_v2 SET position=?, x=? WHERE id=?').run(item.position, boundary === 'placement' ? 1 : 0, item.id);
    }
    const read = subscribe('viewer', boundary !== 'legacy');
    if (boundary === 65536 || boundary === 65537) {
      const frame = { type: 'board.delta', namespace: 'shared', ...project(items).get('root')! };
      const extra = boundary - Buffer.byteLength(JSON.stringify(frame));
      items[0].data.text += 'é'.repeat(Math.floor(extra / 2)) + 'x'.repeat(extra % 2);
      frame.replacements[0].data.text = items[0].data.text;
      expect(Buffer.byteLength(JSON.stringify(frame))).toBe(boundary);
    }
    const deltas = project(items, boundary === 'placement');
    if (boundary === 'epoch') deltas.get('root')!.operationEpoch = 'different';
    if (boundary === 'base') deltas.get('root')!.baseRevision = 9;
    commit(items, deltas);
    const frames = read();
    expect(frames).toHaveLength(1);
    const delta = boundary === 32 || boundary === 65536;
    expect(frames[0].type).toBe(delta ? 'board.delta' : 'board.operation');
    const delivered = delta ? frames[0].replacements : frames[0].payload.items;
    expect(delivered.map((item: any) => [item.id, item.data.text])).toEqual(items.map(item => [item.id, item.data.text]));
    if (boundary === 65536) expect(Buffer.byteLength(JSON.stringify(frames[0]))).toBe(boundary);
  });
}
