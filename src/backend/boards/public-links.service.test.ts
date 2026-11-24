import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createTestWorkspace } from '../test-helpers/testWorkspace';
import { getPublicBoardPayload, getOwnerPublicLink, hashPublicLinkSessionToken, publicBoardIsInScope, publicLinkSessionIsValid, setOwnerPublicLink, unlockPublicLink } from './public-links.service';

describe('public links', () => {
  let workspace: ReturnType<typeof createTestWorkspace>;
  beforeEach(() => {
    workspace = createTestWorkspace();
    workspace.insertAccount('owner');
    workspace.insertBoard('root', 'owner');
    workspace.insertBoard('child', 'owner', 'root');
  });
  afterEach(() => workspace.close());

  test('enables and disables a link', () => {
    const link = setOwnerPublicLink('owner', 'root', true);
    if (!link || !('token' in link)) throw new Error('Expected an enabled link');
    expect(getOwnerPublicLink('owner', 'root')).toMatchObject({ enabled: true, token: link.token });
    expect(publicBoardIsInScope(link.token, 'root')).toBe(true);
    expect(publicBoardIsInScope(link.token, 'child')).toBe(false);
    setOwnerPublicLink('owner', 'root', false);
    expect(publicBoardIsInScope(link.token, 'root')).toBe(false);
    expect(getOwnerPublicLink('owner', 'root')?.enabled).toBe(false);
  });
  test('password unlock creates a session that is revoked when the link is disabled', async () => {
    const token = 'abcdefghijk';
    workspace.insertPublicLink('root', token);
    const hash = await Bun.password.hash('password', { algorithm: 'bcrypt', cost: 4 });
    workspace.db.query('UPDATE public_board_links SET password_hash = ? WHERE board_id = ?').run(hash, 'root');
    expect((await unlockPublicLink(token, 'wrong')).status).toBe('incorrect');
    const unlocked = await unlockPublicLink(token, 'password');
    expect(unlocked.status).toBe('ok');
    if (!('sessionToken' in unlocked) || !unlocked.sessionToken) throw new Error('Expected a session');
    const session = hashPublicLinkSessionToken(unlocked.sessionToken);
    expect(publicLinkSessionIsValid(token, session)).toBe(true);
    setOwnerPublicLink('owner', 'root', false);
    expect(publicLinkSessionIsValid(token, session)).toBe(false);
  });

});

describe('public board projection', () => {
  let workspace: ReturnType<typeof createTestWorkspace>;
  const token = 'abcdefghijk';
  beforeEach(() => {
    workspace = createTestWorkspace();
    workspace.insertAccount('owner');
    workspace.insertBoard('root', 'owner');
    workspace.insertPublicLink('root', token);
  });
  afterEach(() => workspace.close());

  test('requires a visible placement for each child board', () => {
    workspace.insertBoard('child', 'owner', 'root');
    workspace.insertBoard('unplaced', 'owner', 'root');
    workspace.insertItem('child', 'root', 'board', {});
    expect(publicBoardIsInScope(token, 'child')).toBe(true);
    expect(publicBoardIsInScope(token, 'unplaced')).toBe(false);
    workspace.db.query("DELETE FROM board_items_v2 WHERE id = 'child'").run();
    expect(publicBoardIsInScope(token, 'child')).toBe(false);
    workspace.insertItem('child', 'root', 'board', {});
    workspace.db.query("UPDATE boards_v2 SET trashed_at = 1 WHERE id = 'child'").run();
    expect(publicBoardIsInScope(token, 'child')).toBe(false);
  });

  test('strips duplicate prompts from items and nested cards', () => {
    workspace.insertItem('note', 'root', 'note', { syncDuplicatePrompt: { secret: true } });
    workspace.insertItem('column', 'root', 'column', { cards: [
      { id: 'nested', type: 'note', data: { syncDuplicatePrompt: { secret: true } } }
    ] });
    const payload = getPublicBoardPayload(token, 'root');
    expect(payload!.items.find((item: any) => item.id === 'note').data.syncDuplicatePrompt).toBeUndefined();
    expect(payload!.items.find((item: any) => item.id === 'column').data.cards[0].data.syncDuplicatePrompt).toBeUndefined();
  });
});
