import { getCurrentSessionUser, getSessionUser } from '../auth/session.service';
import { config } from '../config';
import { readJson, safeDecodeURIComponent } from '../http/request';
import { json } from '../http/responses';
import { requireProtocolVersion } from '../http/router';
import { deleteQuickNote, getQuickNote, listQuickNotes, createQuickNote, updateQuickNote } from '../quick-notes/quick-notes.service';
import { deleteProfilePhoto, getProfilePhoto, getProfilePhotoMetadata, putProfilePhoto, readProfilePhotoBody } from '../profile/profile-photo.service';
import { transferQuickNoteToBoard } from '../boards/operation.service';

export async function handleAccountRoutes(request: Request, url: URL) {
  const MAX_REQUEST_BYTES = config.maxBoardRequestBytes;
    if (url.pathname === '/api/account/profile-photo/meta' || url.pathname === '/api/account/profile-photo') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      const isMetadata = url.pathname.endsWith('/meta');
      if (isMetadata && request.method === 'GET') return json(getProfilePhotoMetadata(user.user_id));
      if (!isMetadata && request.method === 'GET') {
        try {
          const photo = getProfilePhoto(user.user_id);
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

    if (url.pathname === '/api/account/quick-notes' && request.method === 'GET') {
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

    if (url.pathname === '/api/account/quick-notes' && request.method === 'POST') {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      const parsed = await readJson(request, MAX_REQUEST_BYTES);
      if (parsed.error) return json({ error: parsed.error }, parsed.status);
      if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
      const body = parsed.body;
      if (!body || typeof body !== 'object' || Array.isArray(body)
          || Object.keys(body).some(key => !['createKey', 'contentType', 'content'].includes(key))) return json({ error: 'Quick Note request is invalid.' }, 400);
      try { return json(createQuickNote(user.user_id, body), 201); }
      catch (error: any) {
        if (error?.status) return json({ error: error.message }, error.status);
        throw error;
      }
    }

    const quickNoteMatch = url.pathname.match(/^\/api\/account\/quick-notes\/([^/]+)(?:\/(transfer))?$/);
    if (quickNoteMatch) {
      const user = getSessionUser(request);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      const noteId = safeDecodeURIComponent(quickNoteMatch[1]);
      if (!noteId || noteId.length > 128) return json({ error: 'Invalid Quick Note id.' }, 400);
      const transferAction = quickNoteMatch[2] === 'transfer';
      if ((transferAction && request.method !== 'POST')
          || (!transferAction && !['GET', 'PUT', 'DELETE'].includes(request.method))) return json({ error: 'Method not allowed' }, 405);
      if (transferAction) {
        const protocolError = requireProtocolVersion(request);
        if (protocolError) return protocolError;
      }
      try {
        if (request.method === 'GET' && !transferAction) return json({ item: getQuickNote(user.user_id, noteId) });
        const parsed = await readJson(request, MAX_REQUEST_BYTES);
        if (parsed.error) return json({ error: parsed.error }, parsed.status);
        if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
        if (request.method === 'PUT' && !transferAction) {
          const body = parsed.body;
          if (!body || typeof body !== 'object' || Array.isArray(body)
              || Object.keys(body).some(key => !['expectedRevision', 'content'].includes(key))) return json({ error: 'Quick Note request is invalid.' }, 400);
          return json(updateQuickNote(user.user_id, noteId, body.expectedRevision, body.content));
        }
        if (request.method === 'DELETE' && !transferAction) {
          const body = parsed.body;
          if (!body || typeof body !== 'object' || Array.isArray(body)
              || Object.keys(body).some(key => key !== 'expectedRevision')) return json({ error: 'Quick Note request is invalid.' }, 400);
          return json(deleteQuickNote(user.user_id, noteId, body.expectedRevision));
        }
        if (request.method === 'POST' && transferAction) {
          if (!getCurrentSessionUser(request, user.user_id)) return json({ error: 'Unauthorized' }, 401);
          return json(transferQuickNoteToBoard(user.user_id, noteId, parsed.body));
        }
        return json({ error: 'Method not allowed' }, 405);
      } catch (error: any) {
        if (error?.status) return json({ error: error.message }, error.status);
        throw error;
      }
    }

}
