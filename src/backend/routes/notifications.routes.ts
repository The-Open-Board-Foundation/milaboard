import { getCurrentSessionUser, getSessionUser } from '../auth/session.service';
import { readAccountProfilePhoto } from './account.routes';
import { notificationPhotoActor, markNotificationScopeRead, listBoardNotifications, listBoardNotificationsPage, revalidateBoardNotifications, markBoardNotificationsRead } from '../boards/board-notifications';
import { readJson } from '../http/request';
import { json } from '../http/responses';

export async function handleNotificationRoutes(request: Request, url: URL) {
  if (url.pathname === '/api/notifications' && request.method === 'GET') {
    return listNotifications(request, url);
  }

  if (url.pathname === '/api/notifications/revalidate' && request.method === 'POST') {
    return revalidateNotifications(request);
  }

  if (url.pathname === '/api/notifications/read' && request.method === 'POST') {
    return readNotifications(request);
  }
}

function listNotifications(request: Request, url: URL) {
  const user = getSessionUser(request);
  if (!user) return json({ error: 'Unauthorized' }, 401);
  const avatar = url.searchParams.get('avatar');
  if (avatar) {
    const actor = notificationPhotoActor(user.user_id, avatar, url.searchParams.get('type') || '');
    return actor ? readAccountProfilePhoto(actor) : json({ error: 'Photo unavailable.' }, 404);
  }
  if (url.searchParams.has('cursor') || url.searchParams.has('limit')) {
    const cursor = url.searchParams.get('cursor');
    const limit = url.searchParams.get('limit');
    if ((cursor !== null && (cursor.length < 1 || cursor.length > 128))
        || (limit !== null && limit !== '100')) {
      return json({ error: 'Notification cursor is invalid.' }, 400);
    }
    const page = listBoardNotificationsPage(user.user_id, cursor);
    if (page.error) return json({ error: page.error }, page.status);
    return json(page);
  }
  const rawOffset = url.searchParams.get('offset');
  const offset = rawOffset === null ? 0 : Number(rawOffset);
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1_000_000) {
    return json({ error: 'Notification offset is invalid.' }, 400);
  }
  return json(listBoardNotifications(user.user_id, offset));
}

async function revalidateNotifications(request: Request) {
  const user = getSessionUser(request);
  if (!user) return json({ error: 'Unauthorized' }, 401);
  const parsed = await readJson(request, 256 * 1024);
  if (parsed.error) return json({ error: parsed.error }, parsed.status);
  const items = parsed.body?.items;
  const allowedTypes = ['board-change', 'task-reminder', 'mention', 'task-assignment'];
  if (!Array.isArray(items) || items.length > 1_000
      || items.some(item => !item || typeof item !== 'object' || Array.isArray(item)
        || Object.keys(item).some(key => !['id', 'type'].includes(key))
        || typeof item.id !== 'string' || item.id.length < 1 || item.id.length > 128
        || !allowedTypes.includes(item.type))) {
    return json({ error: 'Notification revalidation items are invalid.' }, 400);
  }
  if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
  return json(revalidateBoardNotifications(user.user_id, items));
}

async function readNotifications(request: Request) {
  const user = getSessionUser(request);
  if (!user) return json({ error: 'Unauthorized' }, 401);
  const parsed = await readJson(request);
  if (parsed.error) return json({ error: parsed.error }, parsed.status);
  if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
  const items = parsed.body?.items;
  const scope = parsed.body;
  if (scope && Object.keys(scope).length === 1 && (scope.all === true
      || typeof scope.boardId === 'string' || typeof scope.remoteUrl === 'string')) {
    return json(markNotificationScopeRead(user.user_id, scope));
  }
  if (!Array.isArray(items) || items.length > 100
      || items.some(item => !item || typeof item !== 'object' || Array.isArray(item)
        || Object.keys(item).some(key => !['id', 'version', 'type'].includes(key))
        || typeof item.id !== 'string' || item.id.length < 1 || item.id.length > 128
        || !Number.isSafeInteger(item.version) || item.version < 1
        || (item.type !== undefined && !['task-reminder', 'mention', 'task-assignment'].includes(item.type))
        || (['task-reminder', 'mention', 'task-assignment'].includes(item.type) && item.version !== 1))) {
    return json({ error: 'Notification read items are invalid.' }, 400);
  }
  return json(markBoardNotificationsRead(user.user_id, items));
}
