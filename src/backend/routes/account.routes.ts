import { getCurrentSessionUser, getSessionUser } from '../auth/session.service';
import { config } from '../config';
import { readJson, safeDecodeURIComponent } from '../http/request';
import { json } from '../http/responses';
import { requireProtocolVersion } from '../http/router';
import { deleteQuickNote, getQuickNote, listQuickNotes, createQuickNote, updateQuickNote } from '../quick-notes/quick-notes.service';
import { deleteProfilePhoto, getProfilePhoto, getProfilePhotoMetadata, putProfilePhoto, readProfilePhotoBody } from '../profile/profile-photo.service';
import { transferQuickNoteToBoard } from '../boards/operation.service';

const MAX_REQUEST_BYTES = config.maxBoardRequestBytes;

export function readAccountProfilePhoto(userId: string) {
  try {
    const photo = getProfilePhoto(userId);
    return new Response(photo.bytes, {
      status: 200,
      headers: {
        'Content-Type': photo.contentType,
        'Content-Length': String(photo.bytes.byteLength),
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff'
      }
    });
  } catch (error: any) {
    if (error?.status) return json({ error: error.message }, error.status);
    throw error;
  }
}

async function handleProfilePhoto(request: Request, url: URL) {
  const user = getSessionUser(request);
  if (!user) return json({ error: 'Unauthorized' }, 401);
  const isMetadata = url.pathname.endsWith('/meta');
  if (isMetadata && request.method === 'GET') return json(getProfilePhotoMetadata(user.user_id));
  if (!isMetadata && request.method === 'GET') {
    return readAccountProfilePhoto(user.user_id);
  }
  if (isMetadata || !['PUT', 'DELETE'].includes(request.method)) return json({ error: 'Method not allowed' }, 405);
  const rawRevision = request.headers.get('x-profile-photo-revision');
  if (rawRevision === null || !/^(?:0|[1-9]\d*)$/.test(rawRevision)) return json({ error: 'Profile photo revision is invalid.' }, 400);
  const expectedRevision = Number(rawRevision);
  if (!Number.isSafeInteger(expectedRevision)) return json({ error: 'Profile photo revision is invalid.' }, 400);
  const reauthorize = () => Boolean(getCurrentSessionUser(request, user.user_id));
  try {
    if (request.method === 'PUT') {
      const body = await readProfilePhotoBody(request, user.user_id);
      if (!reauthorize()) return json({ error: 'Unauthorized' }, 401);
      return json(putProfilePhoto(user.user_id, expectedRevision, body, reauthorize));
    }
    return json(deleteProfilePhoto(user.user_id, expectedRevision, reauthorize));
  } catch (error: any) {
    if (error?.status) return json({ error: error.message }, error.status);
    throw error;
  }
}

function listAccountQuickNotes(request: Request, url: URL) {
  const user = getSessionUser(request);
  if (!user) return json({ error: 'Unauthorized' }, 401);
  const rawLimit = url.searchParams.get('limit');
  const limit = rawLimit === null ? 50 : Number(rawLimit);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) return json({ error: 'Quick Notes limit is invalid.' }, 400);
  try {
    return json(listQuickNotes(user.user_id, { cursor: url.searchParams.get('cursor'), limit }));
  } catch (error: any) {
    if (error?.status) return json({ error: error.message }, error.status);
    throw error;
  }
}

function hasQuickNoteFields(body: unknown, fields: string[]) {
  return body && typeof body === 'object' && !Array.isArray(body)
    && Object.keys(body).every(key => fields.includes(key));
}

async function createAccountQuickNote(request: Request) {
  const user = getSessionUser(request);
  if (!user) return json({ error: 'Unauthorized' }, 401);
  const parsed = await readJson(request, MAX_REQUEST_BYTES);
  if (parsed.error) return json({ error: parsed.error }, parsed.status);
  if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
  const body = parsed.body;
  if (!hasQuickNoteFields(body, ['createKey', 'contentType', 'content'])) return json({ error: 'Quick Note request is invalid.' }, 400);
  try { return json(createQuickNote(user.user_id, body), 201); }
  catch (error: any) {
    if (error?.status) return json({ error: error.message }, error.status);
    throw error;
  }
}

function applyQuickNoteRequest(request: Request, userId: string, noteId: string, transferAction: boolean, body: any) {
  if (request.method === 'PUT' && !transferAction) {
    if (!hasQuickNoteFields(body, ['expectedRevision', 'content'])) return json({ error: 'Quick Note request is invalid.' }, 400);
    return json(updateQuickNote(userId, noteId, body.expectedRevision, body.content));
  }
  if (request.method === 'DELETE' && !transferAction) {
    if (!hasQuickNoteFields(body, ['expectedRevision'])) return json({ error: 'Quick Note request is invalid.' }, 400);
    return json(deleteQuickNote(userId, noteId, body.expectedRevision));
  }
  if (request.method === 'POST' && transferAction) {
    if (!getCurrentSessionUser(request, userId)) return json({ error: 'Unauthorized' }, 401);
    return json(transferQuickNoteToBoard(userId, noteId, body));
  }
  return json({ error: 'Method not allowed' }, 405);
}

async function handleQuickNote(request: Request, quickNoteMatch: RegExpMatchArray) {
  const user = getSessionUser(request);
  if (!user) return json({ error: 'Unauthorized' }, 401);
  const noteId = safeDecodeURIComponent(quickNoteMatch[1]);
  if (!noteId || noteId.length > 128) return json({ error: 'Invalid Quick Note id.' }, 400);
  const transferAction = quickNoteMatch[2] === 'transfer';
  const allowedMethods = transferAction ? ['POST'] : ['GET', 'PUT', 'DELETE'];
  if (!allowedMethods.includes(request.method)) return json({ error: 'Method not allowed' }, 405);
  if (transferAction) {
    const protocolError = requireProtocolVersion(request);
    if (protocolError) return protocolError;
  }
  try {
    if (request.method === 'GET' && !transferAction) return json({ item: getQuickNote(user.user_id, noteId) });
    const parsed = await readJson(request, MAX_REQUEST_BYTES);
    if (parsed.error) return json({ error: parsed.error }, parsed.status);
    if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
    return applyQuickNoteRequest(request, user.user_id, noteId, transferAction, parsed.body);
  } catch (error: any) {
    if (error?.status) return json({ error: error.message }, error.status);
    throw error;
  }
}

export async function handleAccountRoutes(request: Request, url: URL) {
  if (url.pathname === '/api/account/profile-photo/meta' || url.pathname === '/api/account/profile-photo') {
    return handleProfilePhoto(request, url);
  }

  if (url.pathname === '/api/account/quick-notes' && request.method === 'GET') {
    return listAccountQuickNotes(request, url);
  }

  if (url.pathname === '/api/account/quick-notes' && request.method === 'POST') {
    return createAccountQuickNote(request);
  }

  const quickNoteMatch = url.pathname.match(/^\/api\/account\/quick-notes\/([^/]+)(?:\/(transfer))?$/);
  if (quickNoteMatch) {
    return handleQuickNote(request, quickNoteMatch);
  }
}
