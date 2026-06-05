import { existsSync } from 'node:fs';
import { join, normalize } from 'node:path';
import { Database } from 'bun:sqlite';

const port = Number(Bun.env.PORT || 4000);
const isProduction = Bun.env.NODE_ENV === 'production';
const publicRoot = join(import.meta.dir, '../../dist');
const dbPath = join(import.meta.dir, '../../milaboard.sqlite');
const db = new Database(dbPath);

db.exec(`
  CREATE TABLE IF NOT EXISTS board_items (
    id TEXT PRIMARY KEY,
    parent_board_id TEXT NOT NULL,
    type TEXT NOT NULL,
    x REAL NOT NULL,
    y REAL NOT NULL,
    data TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE INDEX IF NOT EXISTS idx_board_items_parent
    ON board_items(parent_board_id, position);
`);

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });

const serveStatic = async (pathname) => {
  const requestedPath = pathname === '/' ? '/index.html' : pathname;
  const filePath = normalize(join(publicRoot, requestedPath));

  if (!filePath.startsWith(normalize(publicRoot))) {
    return new Response('Forbidden', { status: 403 });
  }

  if (existsSync(filePath)) {
    return new Response(Bun.file(filePath));
  }

  const appShell = join(publicRoot, 'index.html');
  if (existsSync(appShell)) {
    return new Response(Bun.file(appShell));
  }

  return new Response('Frontend build not found. Run `bun run build` first.', { status: 404 });
};

const readJson = async (request) => {
  try {
    return await request.json();
  } catch {
    return null;
  }
};

const normalizeBoardId = (value) => {
  const id = String(value || 'home').trim();
  return id.length > 0 ? id : 'home';
};

const getBoardTitle = (boardId) => {
  if (boardId === 'home') return 'Home';
  const row = db
    .query('SELECT data FROM board_items WHERE id = ? AND type = ? LIMIT 1')
    .get(boardId, 'board');
  if (!row) return 'Board';
  try {
    return JSON.parse(row.data).label || 'Board';
  } catch {
    return 'Board';
  }
};

const getBreadcrumbs = (boardId) => {
  const crumbs = [{ id: 'home', title: 'Home', color: null, icon: 'home' }];
  let currentId = boardId;
  const seen = new Set(['home']);

  while (currentId && currentId !== 'home' && !seen.has(currentId)) {
    seen.add(currentId);
    const row = db
      .query('SELECT id, parent_board_id, data FROM board_items WHERE id = ? AND type = ? LIMIT 1')
      .get(currentId, 'board');
    if (!row) break;

    let data = {};
    try {
      data = JSON.parse(row.data);
    } catch {}

    crumbs.splice(1, 0, {
      id: row.id,
      title: data.label || 'Board',
      color: data.color || '#dc9393',
      icon: data.icon || 'pen'
    });
    currentId = row.parent_board_id;
  }

  if (boardId !== 'home' && crumbs[crumbs.length - 1]?.id !== boardId) {
    crumbs.push({ id: boardId, title: getBoardTitle(boardId), color: '#dc9393', icon: 'pen' });
  }

  return crumbs;
};

const getChildCounts = (boardIds) => {
  if (!boardIds.length) return {};
  const placeholders = boardIds.map(() => '?').join(',');
  const rows = db
    .query(`SELECT parent_board_id, COUNT(*) AS count FROM board_items WHERE type != 'arrow' AND parent_board_id IN (${placeholders}) GROUP BY parent_board_id`)
    .all(...boardIds);
  return Object.fromEntries(rows.map((row) => [row.parent_board_id, row.count]));
};

const getBoardPayload = (boardId) => {
  const items = db
    .query('SELECT id, type, x, y, data FROM board_items WHERE parent_board_id = ? ORDER BY position ASC')
    .all(boardId)
    .map((row) => ({
      id: row.id,
      type: row.type,
      x: row.x,
      y: row.y,
      data: JSON.parse(row.data)
    }));

  const boardIds = items.filter((item) => item.type === 'board').map((item) => item.id);
  const childCounts = getChildCounts(boardIds);

  return {
    boardId,
    breadcrumbs: getBreadcrumbs(boardId),
    childCounts,
    items
  };
};

const saveBoardItems = db.transaction((boardId, items) => {
  db.query('DELETE FROM board_items WHERE parent_board_id = ?').run(boardId);
  const insert = db.query(`
    INSERT INTO board_items (id, parent_board_id, type, x, y, data, position, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
  `);

  items.forEach((item, index) => {
    insert.run(
      item.id,
      boardId,
      item.type,
      Number(item.x || 0),
      Number(item.y || 0),
      JSON.stringify(item.data || {}),
      index
    );
  });
});

Bun.serve({
  port,
  async fetch(request) {
    const url = new URL(request.url);

    if (url.pathname === '/api/health') {
      return json({
        ok: true,
        app: 'milaboard',
        mode: isProduction ? 'production' : 'development'
      });
    }

    if (url.pathname === '/api/config') {
      return json({
        appName: 'Milaboard',
        selfHosted: true
      });
    }

    const boardMatch = url.pathname.match(/^\/api\/boards\/([^/]+)$/);
    if (boardMatch && request.method === 'GET') {
      return json(getBoardPayload(normalizeBoardId(decodeURIComponent(boardMatch[1]))));
    }

    if (boardMatch && request.method === 'PUT') {
      const boardId = normalizeBoardId(decodeURIComponent(boardMatch[1]));
      const body = await readJson(request);
      if (!body || !Array.isArray(body.items)) {
        return json({ error: 'Expected { items: [...] }' }, 400);
      }
      saveBoardItems(boardId, body.items);
      return json(getBoardPayload(boardId));
    }

    return serveStatic(url.pathname);
  }
});

console.log(`Milaboard server listening on http://localhost:${port}`);
