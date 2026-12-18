import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createTestWorkspace } from '../test-helpers/testWorkspace';
import { getBoardAccess, sanitizeSharedPayload } from './access.service';

describe('board access', () => {
  let workspace: ReturnType<typeof createTestWorkspace>;
  beforeEach(() => {
    workspace = createTestWorkspace();
    workspace.insertAccount('owner');
    workspace.insertAccount('member');
    workspace.insertBoard('root', 'owner');
    workspace.insertBoard('child', 'owner', 'root');
  });
  afterEach(() => workspace.close());

  test('owner and direct member access', () => {
    expect(getBoardAccess('owner', 'root')?.role).toBe('owner');
    expect(getBoardAccess('member', 'root')).toBeNull();
    workspace.insertShare('root', 'member', 'owner', 'viewer');
    expect(getBoardAccess('member', 'root')?.role).toBe('viewer');
  });

  test('inherits the strongest active role', () => {
    workspace.insertShare('root', 'member', 'owner', 'editor');
    workspace.insertShare('child', 'member', 'owner', 'viewer');
    expect(getBoardAccess('member', 'child')?.role).toBe('editor');
    workspace.db.query("UPDATE board_members SET revoked_at = CURRENT_TIMESTAMP WHERE board_id = 'root'").run();
    expect(getBoardAccess('member', 'child')?.role).toBe('viewer');
    workspace.db.query("UPDATE board_members SET revoked_at = CURRENT_TIMESTAMP WHERE board_id = 'child'").run();
    expect(getBoardAccess('member', 'child')).toBeNull();
  });

  test('trashed ancestors and column containers are read only', () => {
    workspace.insertShare('root', 'member', 'owner', 'editor');
    workspace.db.query("UPDATE boards_v2 SET trashed_at = CURRENT_TIMESTAMP WHERE id = 'root'").run();
    expect(getBoardAccess('member', 'child')).toMatchObject({ trashed: true, readOnly: true });
    workspace.insertBoard('column', 'owner', null, 'column');
    expect(getBoardAccess('owner', 'column')).toMatchObject({ readOnly: true });
  });
  test('rejects cycles and cross-owner parent chains', () => {
    workspace.insertShare('root', 'member', 'owner', 'viewer');
    workspace.db.query("UPDATE boards_v2 SET parent_board_id = 'child' WHERE id = 'root'").run();
    expect(getBoardAccess('owner', 'child')).toBeNull();
    expect(getBoardAccess('member', 'child')).toBeNull();
    workspace.db.query("UPDATE boards_v2 SET parent_board_id = NULL WHERE id = 'root'").run();
    workspace.insertAccount('other');
    workspace.insertBoard('foreign', 'other');
    workspace.db.query("UPDATE boards_v2 SET parent_board_id = 'foreign' WHERE id = 'child'").run();
    expect(getBoardAccess('owner', 'child')).toBeNull();
    expect(getBoardAccess('member', 'child')).toBeNull();
  });

  test('does not inherit access after a child is detached', () => {
    workspace.insertShare('root', 'member', 'owner', 'viewer');
    workspace.db.query("UPDATE boards_v2 SET parent_board_id = NULL WHERE id = 'child'").run();
    expect(getBoardAccess('member', 'child')).toBeNull();
    expect(getBoardAccess('owner', 'child')?.role).toBe('owner');
  });

  test('redacts inaccessible shortcut targets, including nested cards', () => {
    workspace.insertShare('root', 'member', 'owner', 'viewer');
    workspace.insertBoard('private', 'owner');
    const project = (user: string) => sanitizeSharedPayload(user, { items: [
      { type: 'shortcut', data: { targetBoardId: 'child' } },
      { type: 'column', data: { cards: [{ type: 'shortcut', data: { targetBoardId: 'private' } }] } }
    ] });
    const payload = project('member');
    expect(project('owner').items[1].data.cards[0].data.targetBoardId).toBe('private');
    workspace.insertShare('private', 'member', 'owner', 'viewer');
    expect(project('member').items[1].data.cards[0].data.targetBoardId).toBe('private');
    expect(payload.items[0].data.targetBoardId).toBe('child');
    expect(payload.items[1].data.cards[0].data).not.toHaveProperty('targetBoardId');
  });

});
