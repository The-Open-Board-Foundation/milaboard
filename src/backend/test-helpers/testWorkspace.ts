import { createAdminStore } from '../admin/admin-store';
import { setTestAdminStore } from '../admin/admin-instance';
import { createDatabase, setTestDatabase, withTestDatabase } from '../database/connection';

export const createTestWorkspace = () => {
  const database = createDatabase(':memory:');
  const admin = createAdminStore(':memory:');
  setTestDatabase(database);
  setTestAdminStore(admin);
  return {
    db: database,
    withDatabase: <T>(fn: () => T | Promise<T>) => withTestDatabase(database, fn),
    insertAccount(id: string) {
      database.query('INSERT INTO users (id, email, first_name, password_hash) VALUES (?, ?, ?, ?)')
        .run(id, `${id}@example.test`, id, 'dummy-password-hash');
    },
    insertBoard(id: string, owner: string, parent: string | null = null, mode = 'board') {
      database.query('INSERT INTO boards_v2 (id, owner_user_id, parent_board_id, kind, container_mode, title) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, owner, parent, 'board', mode, id);
    },
    insertItem(id: string, board: string, type: string, data: object) {
      database.query('INSERT INTO board_items_v2 (id, board_id, type, x, y, data) VALUES (?, ?, ?, 0, 0, ?)')
        .run(id, board, type, JSON.stringify(data));
    },
    insertShare(board: string, user: string, owner: string, role: 'viewer' | 'editor') {
      database.query('INSERT INTO board_members (board_id, user_id, added_by, role) VALUES (?, ?, ?, ?)')
        .run(board, user, owner, role);
    },
    insertPublicLink(board: string, token: string) {
      database.query('INSERT INTO public_board_links (board_id, token) VALUES (?, ?)').run(board, token);
    },
    close() {
      setTestDatabase();
      setTestAdminStore();
      database.close();
      admin.close();
    }
  };
};
