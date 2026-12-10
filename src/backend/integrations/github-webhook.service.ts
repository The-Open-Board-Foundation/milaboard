import { createLogger, formatError } from '../utils/logger';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { GIT_OWNER_PATTERN, GIT_REPO_PATTERN } from '../../shared/domain/gitCard';
import type { GitCardData } from '../../shared/domain/gitCard';
import { updateGitCardItem } from '../../shared/domain/gitCardItems';
import { MAX_BOARD_DATA_BYTES, MAX_ITEM_DATA_BYTES } from '../../shared/domain/limits';
import { publishBoardChanges } from '../boards/realtime';
import { getEffectiveGitHubConfig } from './github-config';
import { db } from '../database/connection';
import { json } from '../http/responses';
import { projectBoardSearchDocuments } from '../search/search.repository';
import { toGitHubCard } from './git/github.provider';
import { canReadGitHubResource } from './integration.service';

const logger = createLogger('github-webhook');

const maxBodyBytes = 512 * 1024;

type ItemRow = {
  id: string;
  board_id: string;
  owner_user_id: string;
  type: string;
  data: string;
};

function parseItemData(data: string) {
  try { return JSON.parse(data); } catch { return null; }
}

function updateItem(row: ItemRow, snapshot: GitCardData) {
  const item = { type: row.type, data: parseItemData(row.data) };
  const next = updateGitCardItem(item, current => {
    if (current.kind !== snapshot.kind || current.number !== snapshot.number
      || current.owner.toLowerCase() !== snapshot.owner.toLowerCase()
      || current.repo.toLowerCase() !== snapshot.repo.toLowerCase()
      || Date.parse(current.updatedAt) > Date.parse(snapshot.updatedAt)) return;

    const git = snapshot.kind === 'pull_request'
      ? { ...snapshot, ciStatus: current.ciStatus, reviewStatus: current.reviewStatus }
      : snapshot;
    if (JSON.stringify({ ...git, syncedAt: current.syncedAt }) !== JSON.stringify(current)) return git;
  });
  if (next !== item) {
    const data = JSON.stringify(next.data);
    if (Buffer.byteLength(data) <= MAX_ITEM_DATA_BYTES) return data;
  }
}

async function applySnapshot(snapshot: GitCardData, privateResourceUrl: string | null) {
  const candidateRows = () => db.query<ItemRow, [string]>(`
    SELECT i.id, i.board_id, i.type, i.data, b.owner_user_id
    FROM board_items_v2 i JOIN boards_v2 b ON b.id = i.board_id
    WHERE i.type IN ('link', 'note', 'todo', 'document', 'column')
      AND i.data LIKE ? ESCAPE '\\'
  `).all(`%${snapshot.repo.replaceAll('_', '\\_')}%`);

  const permittedOwners = new Set<string>();
  if (privateResourceUrl) {
    // A matching card can be created by hand. Verify private access before copying its contents.
    const owners = new Set(candidateRows().filter(row => updateItem(row, snapshot)).map(row => row.owner_user_id));
    for (const ownerId of owners) {
      if (await canReadGitHubResource(ownerId, privateResourceUrl)) permittedOwners.add(ownerId);
    }
  }

  return db.transaction(() => {
    const byBoard = new Map<string, { row: ItemRow; data: string }[]>();
    for (const row of candidateRows()) {
      if (privateResourceUrl && !permittedOwners.has(row.owner_user_id)) continue;
      const data = updateItem(row, snapshot);
      if (!data) continue;
      const items = byBoard.get(row.board_id) ?? [];
      items.push({ row, data });
      byBoard.set(row.board_id, items);
    }
    const changedBoards: string[] = [];
    let updatedItems = 0;
    for (const [boardId, items] of byBoard) {
      const boardItems = db.query<{ id: string; type: string; section: string; data: string }, [string]>(
        'SELECT id, type, section, data FROM board_items_v2 WHERE board_id = ?'
      ).all(boardId);
      const growth = items.reduce((sum, { row, data }) => sum + Buffer.byteLength(data) - Buffer.byteLength(row.data), 0);
      if (growth > 0 && boardItems.reduce((sum, item) => sum + Buffer.byteLength(item.data), growth) > MAX_BOARD_DATA_BYTES) continue;

      const updatedData = new Map(items.map(({ row, data }) => [row.id, data]));
      for (const { row, data } of items) {
        const { revision } = db.query<{ revision: number }, [string, string]>(`
          UPDATE board_items_v2 SET data=?, revision=revision+1, updated_at=CURRENT_TIMESTAMP, updated_by=NULL
          WHERE id=? RETURNING revision
        `).get(data, row.id)!;
        db.query(`INSERT INTO field_versions(board_id,item_id,field_path,revision,updated_by)
          VALUES(?,?,'data',?,NULL) ON CONFLICT(board_id,item_id,field_path)
          DO UPDATE SET revision=excluded.revision,updated_by=NULL`).run(boardId, row.id, revision);
      }
      db.query('UPDATE boards_v2 SET revision=revision+1, updated_at=CURRENT_TIMESTAMP WHERE id=?').run(boardId);
      projectBoardSearchDocuments(db, boardId, boardItems.map(item => ({
        ...item, data: parseItemData(updatedData.get(item.id) ?? item.data) ?? {}
      })));
      changedBoards.push(boardId);
      updatedItems += items.length;
    }
    return { changedBoards, updatedItems };
  })();
}

export async function handleGitHubWebhook(request: Request) {
  logger.debug('GitHub webhook received');
  try {
    const response = await processGitHubWebhook(request);
    if (!response.ok) logger.warn('GitHub webhook rejected', { status: response.status });
    return response;
  } catch (error) {
    logger.error('GitHub webhook processing failed', formatError(error, 'Could not apply webhook event'));
    throw error;
  }
}

async function processGitHubWebhook(request: Request) {
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405, { Allow: 'POST' });
  const { webhookSecret } = getEffectiveGitHubConfig();
  if (!webhookSecret) return json({ error: 'GitHub webhooks are not configured.' }, 503);
  const tooLarge = () => json({ error: 'Request payload is too large.' }, 413);
  if (Number(request.headers.get('content-length')) > maxBodyBytes) return tooLarge();
  const signature = request.headers.get('x-hub-signature-256')?.match(/^sha256=([a-f\d]{64})$/i);
  if (!signature) return json({ error: 'Invalid GitHub webhook signature.' }, 401);

  const body = await readSignedWebhookBody(request, webhookSecret, signature[1], tooLarge);
  if (body.error) return body.error;
  const event = request.headers.get('x-github-event');
  if (event === 'ping') {
    logger.info('GitHub webhook processed', { event: 'ping' });
    return json({ ok: true, pong: true });
  }
  const kind = event === 'issues' ? 'issue' : event === 'pull_request' ? event : null;
  if (!kind) {
    logger.debug('GitHub webhook ignored', { reason: 'unsupported_event' });
    return json({ ok: true, updatedBoards: 0, updatedItems: 0 });
  }

  return applyWebhookEvent(kind, body);
}

async function applyWebhookEvent(kind: 'issue' | 'pull_request', body: { chunks: Uint8Array[]; size: number }) {
  const payload = parseItemData(Buffer.concat(body.chunks, body.size).toString('utf8'));
  const owner = payload?.repository?.owner?.login;
  const repo = payload?.repository?.name;
  const resource = kind === 'issue' ? payload?.issue : payload?.pull_request;
  const number = resource?.number;
  if (!validWebhookResource(owner, repo, resource, number)) {
    return json({ error: 'Invalid GitHub webhook payload.' }, 400);
  }

  const repoUrl = `https://github.com/${owner}/${repo}`;
  const url = `${repoUrl}/${kind === 'issue' ? 'issues' : 'pull'}/${number}`;
  let snapshot: GitCardData;
  try {
    snapshot = toGitHubCard({ provider: 'github', owner, repo, kind, number, url }, resource);
  } catch {
    return json({ error: 'Invalid GitHub webhook payload.' }, 400);
  }
  const { changedBoards, updatedItems } = await applySnapshot(snapshot, payload.repository.private === true ? url : null);
  if (changedBoards.length) publishBoardChanges(changedBoards);
  logger.info('GitHub webhook processed', { event: kind, updatedBoards: changedBoards.length, updatedItems });
  return json({ ok: true, updatedBoards: changedBoards.length, updatedItems });
}

async function readSignedWebhookBody(request: Request, webhookSecret: string, signature: string, tooLarge: () => Response) {
  const mac = createHmac('sha256', webhookSecret);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    if (request.body) {
      const reader = request.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxBodyBytes) {
          await reader.cancel();
          return { error: tooLarge() };
        }
        chunks.push(value);
        mac.update(value);
      }
    }
  } catch {
    return { error: json({ error: 'Could not read the webhook body.' }, 400) };
  }
  if (!timingSafeEqual(mac.digest(), Buffer.from(signature, 'hex'))) {
    return { error: json({ error: 'Invalid GitHub webhook signature.' }, 401) };
  }

  return { chunks, size };
}

function validWebhookResource(owner: any, repo: any, resource: any, number: any) {
  return !(typeof owner !== 'string' || !GIT_OWNER_PATTERN.test(owner) || typeof repo !== 'string' || !GIT_REPO_PATTERN.test(repo)
    || !Number.isSafeInteger(number) || number < 1 || typeof resource.title !== 'string' || !resource.title.trim()
    || (resource.state !== 'open' && resource.state !== 'closed'));
}
