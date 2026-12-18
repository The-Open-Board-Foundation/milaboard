import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { applyBoardOperations, ensureOperationEpoch } from '../boards/operation.service';
import { createTestWorkspace } from '../test-helpers/testWorkspace';
import { searchBoardMatches } from './search.service';

describe('search projection', () => {
  let workspace: ReturnType<typeof createTestWorkspace>;
  beforeEach(() => {
    workspace = createTestWorkspace();
    workspace.insertAccount('owner');
    workspace.insertAccount('member');
    workspace.insertBoard('root', 'owner');
    workspace.db.query("INSERT INTO boards_v2 (id, owner_user_id, kind, title) VALUES ('home', 'owner', 'home', 'Home')").run();
  });
  afterEach(() => workspace.close());

  test('projects committed operations atomically and finds substrings', () => {
    const epoch = ensureOperationEpoch();
    const created = applyBoardOperations('owner', 'root', { mutationId: `${epoch}:create`, baseRevision: 0, operations: [
      { type: 'item.create', item: { id: 'note', type: 'note', x: 0, y: 0, data: { text: 'watermelon' } } }
    ] });
    expect(searchBoardMatches('owner', { boardId: 'root', q: 'termel' }).matches.map((item: any) => item.itemId)).toEqual(['note']);
    const remove = { type: 'item.delete', itemId: 'note', expectedItemRevision: created.revision };
    expect(() => applyBoardOperations('owner', 'root', { mutationId: `${epoch}:bad`, baseRevision: 1, operations: [
      remove,
      { type: 'item.delete', itemId: 'missing', expectedItemRevision: 0 }
    ] })).toThrow('deleted or moved');
    expect(workspace.db.query("SELECT id FROM board_items_v2 WHERE id='note'").get()?.id).toBe('note');
    expect(searchBoardMatches('owner', { boardId: 'root', q: 'termel' }).totalMatches).toBe(1);
    applyBoardOperations('owner', 'root', { mutationId: `${epoch}:delete`, baseRevision: created.revision, operations: [remove] });
    expect(searchBoardMatches('owner', { boardId: 'root', q: 'termel' }).totalMatches).toBe(0);
    expect(workspace.db.query("SELECT id FROM board_items_v2 WHERE id='note'").get()).toBeNull();
  });

  test('hides results after membership is revoked', () => {
    workspace.insertShare('root', 'member', 'owner', 'viewer');
    applyBoardOperations('owner', 'root', { mutationId: `${ensureOperationEpoch()}:create`, baseRevision: 0, operations: [
      { type: 'item.create', item: { id: 'note', type: 'note', x: 0, y: 0, data: { text: 'watermelon' } } }
    ] });
    expect(searchBoardMatches('member', { boardId: 'root', q: 'termel' }).totalMatches).toBe(1);
    workspace.db.query("DELETE FROM board_members WHERE board_id = 'root' AND user_id = 'member'").run();
    expect(() => searchBoardMatches('member', { boardId: 'root', q: 'termel' })).toThrow();
  });

  test('filters matching items by label', () => {
    workspace.db.query("INSERT INTO label_catalog (id, creator_user_id, name, color) VALUES ('lbl_one', 'owner', 'One', '#112233')").run();
    applyBoardOperations('owner', 'root', { mutationId: `${ensureOperationEpoch()}:labels`, baseRevision: 0, operations: [
      { type: 'item.create', item: { id: 'labeled', type: 'note', x: 0, y: 0, data: { text: 'watermelon', labels: ['lbl_one'] } } },
      { type: 'item.create', item: { id: 'plain', type: 'note', x: 0, y: 0, data: { text: 'watermelon' } } }
    ] });
    expect(searchBoardMatches('owner', { boardId: 'root', q: 'termel', labelId: 'lbl_one' }).matches.map((item: any) => item.itemId)).toEqual(['labeled']);
  });

});
