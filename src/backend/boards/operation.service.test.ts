import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createTestWorkspace } from '../test-helpers/testWorkspace';
import { applyBoardOperations, ensureOperationEpoch } from './operation.service';
import { createTodoContent } from '../../shared/domain/todoContent';
import { loadOwnerBoardGraph } from './board-graph.repository';

describe('board operations', () => {
  let workspace: ReturnType<typeof createTestWorkspace>;
  beforeEach(() => {
    workspace = createTestWorkspace();
    workspace.insertAccount('owner');
    workspace.insertAccount('member');
    workspace.insertBoard('root', 'owner');
    workspace.db.query("INSERT INTO boards_v2 (id, owner_user_id, kind, title) VALUES ('home', 'owner', 'home', 'Home')").run();
  });
  afterEach(() => workspace.close());

  test('replays a mutation and rejects a different operation with the same id', () => {
    const body = { mutationId: `${ensureOperationEpoch()}:one`, baseRevision: 0,
      operations: [{ type: 'board.metadata', title: 'Updated', expectedBoardRevision: 0 }] };
    const result = applyBoardOperations('owner', 'root', body);
    expect(result.revision).toBe(1);
    expect(applyBoardOperations('owner', 'root', body)).toEqual(result);
    expect(() => applyBoardOperations('owner', 'root', { ...body, operations: [{ ...body.operations[0], title: 'Other' }] })).toThrow();
  });

  test('patches one board without loading items from 99 other boards', () => {
    workspace.insertShare('root', 'member', 'owner', 'viewer');
    for (let board = 0; board < 100; board++) {
      const boardId = board === 0 ? 'root' : `board-${board}`;
      if (board) workspace.insertBoard(boardId, 'owner');
      for (let item = 0; item < 50; item++) workspace.insertItem(`item-${board}-${item}`, boardId, 'note', { text: 'Hello' });
    }
    const scoped = loadOwnerBoardGraph(workspace.db, 'owner', ['root']);
    expect(scoped.items.size).toBe(1);
    expect(scoped.items.get('root')).toHaveLength(50);
    expect(scoped.boards.size).toBe(101);
    workspace.db.query("UPDATE board_items_v2 SET data = 'invalid' WHERE id = 'item-1-0'").run();
    const body = { mutationId: `${ensureOperationEpoch()}:scoped`, baseRevision: 0, operations: [
      { type: 'item.patch', itemId: 'item-0-0', expectedItemRevision: 0, changes: { x: 42 } }
    ] };
    const result = applyBoardOperations('owner', 'root', body);
    expect(applyBoardOperations('owner', 'root', body)).toEqual(result);
    expect(workspace.db.query("SELECT count(*) AS count FROM boards_v2 WHERE id <> 'root' AND revision <> 0").get()?.count).toBe(0);
    expect(workspace.db.query("SELECT revision FROM boards_v2 WHERE id = 'root'").get()?.revision).toBe(1);
    expect(workspace.db.query('SELECT count(*) AS count FROM mutation_dedup WHERE mutation_id = ?').get(body.mutationId)?.count).toBe(1);
    expect(workspace.db.query("SELECT version, actor_user_id FROM user_board_notifications WHERE board_id = 'root' AND recipient_user_id = 'member'").get())
      .toEqual({ version: 1, actor_user_id: 'owner' });
  });

  test('rejects an expired mutation before retention runs', () => {
    const body = { mutationId: `${ensureOperationEpoch()}:expired`, baseRevision: 0,
      operations: [{ type: 'board.metadata', title: 'Updated', expectedBoardRevision: 0 }] };
    applyBoardOperations('owner', 'root', body);
    workspace.db.query("UPDATE mutation_dedup SET expires_at = datetime('now', '-1 day') WHERE mutation_id = ?").run(body.mutationId);
    expect(() => applyBoardOperations('owner', 'root', body)).toThrow(expect.objectContaining({ status: 410 }));
    expect(workspace.db.query('SELECT 1 FROM mutation_dedup WHERE mutation_id = ?').get(body.mutationId)).not.toBeNull();
  });

  test('rejects viewer writes and accepts editor writes', () => {
    workspace.insertShare('root', 'member', 'owner', 'viewer');
    const body = { mutationId: `${ensureOperationEpoch()}:one`, baseRevision: 0,
      operations: [{ type: 'board.metadata', title: 'Updated', expectedBoardRevision: 0 }] };
    expect(() => applyBoardOperations('member', 'root', body, { shared: true })).toThrow();
    workspace.db.query("UPDATE board_members SET role = 'editor' WHERE board_id = 'root'").run();
    expect(applyBoardOperations('member', 'root', body, { shared: true }).revision).toBe(1);
  });

  test('rejects a cross-board item move by a non-owner editor with 403', () => {
    workspace.insertBoard('destination', 'owner');
    workspace.insertShare('root', 'member', 'owner', 'editor');
    workspace.insertItem('note', 'root', 'note', { text: 'Hello' });
    expect(() => applyBoardOperations('member', 'root', {
      mutationId: `${ensureOperationEpoch()}:move`, baseRevision: 0,
      operations: [{ type: 'item.move', boardId: 'root', toBoardId: 'destination', itemId: 'note',
        expectedItemRevision: 0, expectedDestinationRevision: 0, position: 0 }]
    }, { shared: true })).toThrow(expect.objectContaining({ status: 403 }));
  });
});

describe('operation history and reactions', () => {
  let workspace: ReturnType<typeof createTestWorkspace>;
  beforeEach(() => {
    workspace = createTestWorkspace();
    workspace.insertAccount('owner');
    workspace.insertBoard('root', 'owner');
    workspace.db.query("INSERT INTO boards_v2 (id, owner_user_id, kind, title) VALUES ('home', 'owner', 'home', 'Home')").run();
  });
  afterEach(() => workspace.close());

  test('rejects a stale board revision with 409', () => {
    const mutationId = `${ensureOperationEpoch()}:stale`;
    applyBoardOperations('owner', 'root', { mutationId: `${ensureOperationEpoch()}:first`, baseRevision: 0, operations: [
      { type: 'board.metadata', title: 'First', expectedBoardRevision: 0 }
    ] });
    try {
      applyBoardOperations('owner', 'root', { mutationId, baseRevision: 0, operations: [
        { type: 'board.metadata', title: 'Changed', expectedBoardRevision: 0 }
      ] });
      throw new Error('Expected a conflict');
    } catch (error: any) {
      expect(error.status).toBe(409);
    }
  });

  test('undo restores the prior title', () => {
    const epoch = ensureOperationEpoch();
    const result = applyBoardOperations('owner', 'root', { mutationId: `${epoch}:change`, baseRevision: 0, operations: [
      { type: 'board.metadata', title: 'Changed', expectedBoardRevision: 0 }
    ] });
    applyBoardOperations('owner', 'root', { mutationId: `${epoch}:undo`, baseRevision: 1, operations: result.inverseOperations });
    expect(workspace.db.query('SELECT title FROM boards_v2 WHERE id = ?').get('root')?.title).toBe('root');
  });

  test('undoes a grouped create and position change', () => {
    const epoch = ensureOperationEpoch();
    const createId = `${epoch}:create`;
    const moveId = `${epoch}:move`;
    applyBoardOperations('owner', 'root', { mutationId: createId, baseRevision: 0, operations: [
      { type: 'item.create', item: { id: 'note', type: 'note', x: 0, y: 0, data: { text: 'Hello' } } }
    ] });
    applyBoardOperations('owner', 'root', { mutationId: moveId, baseRevision: 1, operations: [
      { type: 'item.translate', boardId: 'root', itemId: 'note', expectedItemRevision: 1, dx: 10, dy: 0 }
    ] });
    applyBoardOperations('owner', 'root', { mutationId: `${epoch}:group`, baseRevision: 2, operations: [
      { type: 'mutation.undoGroup', targetBoardId: 'root', targetMutationIds: [moveId, createId] }
    ] });
    expect(workspace.db.query('SELECT id FROM board_items_v2 WHERE id = ?').get('note')).toBeNull();
  });

  test('removes and adds the same reaction in one batch', () => {
    workspace.insertItem('note', 'root', 'note', { reactions: [{ emoji: '👍', userIds: ['owner'] }] });
    const reaction = { type: 'item.react', itemId: 'note', emoji: '👍', expectedItemRevision: 0 };
    applyBoardOperations('owner', 'root', { mutationId: `${ensureOperationEpoch()}:react`, baseRevision: 0, operations: [reaction, reaction] });
    const row = workspace.db.query('SELECT data FROM board_items_v2 WHERE id = ?').get('note');
    expect(JSON.parse(row!.data).reactions).toEqual([{ emoji: '👍', userIds: ['owner'] }]);
  });

  test('does not allow a comment patch to change creatorId', () => {
    workspace.insertItem('note', 'root', 'note', { attachedComments: [
      { id: 'comment', type: 'comment', data: { messages: [], creatorId: 'owner' } }
    ] });
    expect(() => applyBoardOperations('owner', 'root', { mutationId: `${ensureOperationEpoch()}:comment`, baseRevision: 0, operations: [
      { type: 'item.patch', itemId: 'note', expectedItemRevision: 0,
        changes: { data: { attachedComments: [{ id: 'comment', type: 'comment', data: { messages: [], creatorId: 'member' } }] } } }
    ] })).toThrow();
    const row = workspace.db.query('SELECT data FROM board_items_v2 WHERE id = ?').get('note');
    expect(JSON.parse(row!.data).attachedComments[0].data.creatorId).toBe('owner');
  });

  test('pastes a cut task with assignees into an existing To-do list', () => {
    workspace.insertItem('source', 'root', 'todo', { title: 'Source', tasks: [
      { id: 'task', content: createTodoContent('Assigned task'), completed: false, due: { date: '2026-11-24' }, showAssignments: true, assigneeIds: ['owner'] }
    ] });
    workspace.insertItem('target', 'root', 'todo', { title: 'Target', tasks: [] });
    const epoch = ensureOperationEpoch();
    const mutationId = `${epoch}:00000000-0000-4000-8000-000000000001`;
    applyBoardOperations('owner', 'root', { mutationId, baseRevision: 0, operations: [
      { type: 'task.cut', boardId: 'root', itemId: 'source', taskId: 'task', expectedItemRevision: 0,
        expectedTask: { content: createTodoContent('Assigned task'), completed: false, due: { date: '2026-11-24' }, assigneeIds: ['owner'], showAssignments: true } }
    ] });
    applyBoardOperations('owner', 'root', { mutationId: `${epoch}:paste`, baseRevision: 1, operations: [
      { type: 'item.patch', itemId: 'target', expectedItemRevision: 0,
        changes: { data: { title: 'Target', tasks: [{ id: 'pasted', content: createTodoContent('Assigned task'), completed: false, showAssignments: true }] } } },
      { type: 'tasks.pasteCutAssignments', targets: [{ sourceBoardId: 'root', sourceNamespace: 'owner',
        sourceMutationId: mutationId, sourceItemId: 'source', sourceTaskId: 'task', targetItemId: 'target',
        targetTaskId: 'pasted', expectedContent: createTodoContent('Assigned task'), expectedCompleted: false }] }
    ] });
    const row = workspace.db.query('SELECT data FROM board_items_v2 WHERE id = ?').get('target');
    expect(JSON.parse(row!.data).tasks[0].assigneeIds).toEqual(['owner']);
  });

  test('merges a delivered task reminder when a To-do moves to another board', () => {
    workspace.insertBoard('destination', 'owner');
    const reminderAt = '2026-11-24T09:00:00.000Z';
    const task = { id: 'task', content: createTodoContent('Reminder'), completed: false, due: {
      date: '2026-11-24', reminder: { type: '0', at: reminderAt }
    } };
    workspace.insertItem('todo', 'root', 'todo', { title: 'List', tasks: [task] });
    const addNotification = workspace.db.query(`INSERT INTO task_reminder_notifications
      (id, recipient_user_id, board_id, item_id, task_id, reminder_at, reminder_type, task_text, list_title,
       state, delivered_at, read_at) VALUES (?, 'owner', ?, 'todo', 'task', ?, '0', 'Reminder', 'List', 'delivered', ?, NULL)`);
    addNotification.run('source-notification', 'root', reminderAt, reminderAt);
    addNotification.run('target-notification', 'destination', reminderAt, reminderAt);
    expect(() => applyBoardOperations('owner', 'root', { mutationId: `${ensureOperationEpoch()}:move-reminder`, baseRevision: 0, boardRevisions: { destination: 0 },
      operations: [{ type: 'item.move', boardId: 'root', toBoardId: 'destination', itemId: 'todo',
        expectedItemRevision: 0, expectedDestinationRevision: 0, position: 0 }] })).not.toThrow();
    expect(workspace.db.query('SELECT count(*) AS count FROM task_reminder_notifications WHERE board_id = ? AND item_id = ?')
      .get('destination', 'todo')?.count).toBe(1);
  });
});
