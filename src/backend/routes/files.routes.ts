import { config } from '../config';
import { db } from '../database/connection';
import { getCurrentSessionUser, getSessionUser } from '../auth/session.service';
import { safeDecodeURIComponent } from '../http/request';
import { json } from '../http/responses';
import { validateBoardId } from '../validation';
import { getBoardAccess, resolveBoardForUser } from '../boards/access.service';
import { resolveDocumentElementLocation } from '../boards/document-location.service';
import { resolveFileElementLocation } from '../files/file-location.service';
import { deleteUnclaimedAttachment, attachmentDisposition, getAttachmentForDownload,
  getAttachmentPdfPreview, getAttachmentPreview, uploadAttachment } from '../files/attachment.service';

const INLINE_IMAGE_SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'private, no-store',
  'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors 'none'"
};
const SAFE_INLINE_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);

type FileRouteOptions = {
  pdfPreviewError: (message: any, status: any, extra?: Record<string, any>) => Response;
  pdfPreviewResponse: (result: any, options?: any) => Response;
};

export async function handleFileRoutes(request: Request, url: URL, options: FileRouteOptions) {
  if (url.pathname === '/api/attachments/config' && request.method === 'GET') {
    const user = getSessionUser(request);
    if (!user) return json({ error: 'Unauthorized' }, 401);
    return json({ maxFileBytes: config.maxFileBytes });
  }

  const mediaImageRoute = url.pathname.match(/^\/media\/images\/([^/]+)(?:\/[^/]+)?$/);
  if (mediaImageRoute && isAttachmentRead(request.method)) {
    return serveMediaImage(request, mediaImageRoute);
  }

  const fileElementRoute = url.pathname.match(/^\/api\/elements\/([^/]+)$/);
  if (fileElementRoute) {
    return readFileElement(request, fileElementRoute);
  }

  const attachmentRoute = url.pathname.match(/^\/api\/(boards|shared-boards)\/([^/]+)\/attachments(?:\/([^/]+)(\/preview(?:\/pdf)?)?)?$/);
  if (attachmentRoute) {
    return handleAttachmentRoute(request, url, attachmentRoute, options);
  }
}

async function serveMediaImage(request: Request, mediaImageRoute: RegExpMatchArray) {
  const user = getSessionUser(request);
  if (!user) return new Response(null, { status: 401, headers: { 'Cache-Control': 'no-store' } });
  const itemId = safeDecodeURIComponent(mediaImageRoute[1]);
  if (itemId === null || !/^[0-9A-Za-z_-]{1,128}$/.test(itemId)) {
    return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }
  const resolved = db.transaction(() => {
    const location = resolveFileElementLocation({
      db, actorId: user.user_id, itemId, getAccess: getBoardAccess
    });
    if (!location?.boardId) return null;
    const ref = db.query('SELECT attachment_id FROM attachment_refs WHERE board_id = ? AND item_id = ? LIMIT 1')
      .get(location.boardId, itemId);
    return ref?.attachment_id ? { boardId: location.boardId, attachmentId: ref.attachment_id } : null;
  })();
  if (!resolved) {
    return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }
  const { boardId, attachmentId } = resolved;
  try {
    const { attachment, file } = await getAttachmentForDownload({
      db,
      actorId: user.user_id,
      boardId,
      attachmentId,
      reauthorize: (actorId: any, targetBoardId: any) => {
        if (!getCurrentSessionUser(request, actorId)) return null;
        const access = getBoardAccess(actorId, targetBoardId);
        if (!access || access.boardId !== targetBoardId) return null;
        return { ...access, actorId };
      }
    });
    const mime = String(attachment.mimeType || '').toLowerCase();
    if (!SAFE_INLINE_IMAGE_MIMES.has(mime)) {
      return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
    }
    return new Response(request.method === 'HEAD' ? null : file, {
      status: 200,
      headers: {
        'Content-Type': attachment.mimeType,
        'Content-Length': String(attachment.size),
        'Content-Disposition': 'inline',
        ...INLINE_IMAGE_SECURITY_HEADERS
      }
    });
  } catch {
    return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }
}

function readFileElement(request: Request, fileElementRoute: RegExpMatchArray) {
  const user = getSessionUser(request);
  if (!user) return json({ error: 'Unauthorized' }, 401);
  if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405);
  const itemId = safeDecodeURIComponent(fileElementRoute[1]);
  if (itemId === null || !/^[0-9A-Za-z_-]{1,128}$/.test(itemId)) {
    return json({ error: 'Element was not found.' }, 404);
  }
  const location = db.transaction(() => {
    const context = { db, actorId: user.user_id, itemId, getAccess: getBoardAccess };
    const fileLocation = resolveFileElementLocation(context);
    if (fileLocation) return { ...fileLocation, itemType: 'file' };
    return resolveDocumentElementLocation(context);
  })();
  return location ? json(location) : json({ error: 'Element was not found.' }, 404);
}

async function handleAttachmentRoute(request: Request, url: URL, attachmentRoute: RegExpMatchArray, options: FileRouteOptions) {
  const user = getSessionUser(request);
  if (!user) return json({ error: 'Unauthorized' }, 401);
  const namespace = attachmentRoute[1] === 'shared-boards' ? 'shared' : 'owner';
  const decodedBoardId = safeDecodeURIComponent(attachmentRoute[2]);
  const hasAttachmentSegment = attachmentRoute[3] !== undefined;
  const decodedAttachmentId = hasAttachmentSegment ? safeDecodeURIComponent(attachmentRoute[3]) : null;
  if (decodedBoardId === null || validateBoardId(decodedBoardId)) return json({ error: 'Board was not found.' }, 404);
  if (hasAttachmentSegment && !validAttachmentId(decodedAttachmentId)) {
    return json({ error: 'File was not found.' }, 404);
  }
  const isPdfPreview = attachmentRoute[4] === '/preview/pdf';
  const isPreview = attachmentRoute[4] === '/preview' || isPdfPreview;
  const authorize = attachmentAuthorizer(request, namespace, decodedBoardId);

  if (request.method === 'POST' && !hasAttachmentSegment) {
    return uploadBoardAttachment(request, user.user_id, decodedBoardId, authorize);
  }

  if (decodedAttachmentId === null) return json({ error: 'Method not allowed.' }, 405);
  if (request.method === 'DELETE' && !isPreview) {
    return deleteBoardAttachment(user.user_id, decodedBoardId, decodedAttachmentId, authorize);
  }

  if (isAttachmentRead(request.method)) {
    return readBoardAttachment(request, url, user.user_id, decodedBoardId, decodedAttachmentId, isPdfPreview, isPreview, authorize, options);
  }
  return json({ error: 'Method not allowed.' }, 405);
}

async function uploadBoardAttachment(
  request: Request,
  actorId: string,
  decodedBoardId: string,
  authorize: (actorId: any, boardId?: string, writable?: boolean) => any
) {
  const access = authorize(actorId, decodedBoardId, true);
  if (!access) return json({ error: 'You cannot upload files to this board.' }, 403);
  let filename;
  try { filename = decodeURIComponent(request.headers.get('x-file-name') || ''); }
  catch { return json({ error: 'The file name is invalid.' }, 400); }
  try {
    const result = await uploadAttachment({ db, actorId, boardId: decodedBoardId,
      uploadKey: request.headers.get('x-upload-id'), filename, request,
      reauthorize: (actorId: any, boardId: any) => authorize(actorId, boardId, true) });
    return json(result, result.created ? 201 : 200);
  } catch (error: any) {
    if (error?.status) return json({ error: error.message }, error.status);
    throw error;
  }
}

async function readBoardAttachment(
  request: Request,
  url: URL,
  actorId: string,
  decodedBoardId: string,
  decodedAttachmentId: string,
  isPdfPreview: boolean,
  isPreview: boolean,
  authorize: (actorId: any, boardId?: string, writable?: boolean) => any,
  { pdfPreviewError, pdfPreviewResponse }: FileRouteOptions
) {
  const reauthorize = (actorId: any, boardId: any) => authorize(actorId, boardId, false);
  try {
    if (isPdfPreview) {
      const result = await getAttachmentPdfPreview({ db, actorId, boardId: decodedBoardId,
        attachmentId: decodedAttachmentId, reauthorize });
      return pdfPreviewResponse(result, { head: request.method === 'HEAD' });
    }
    if (isPreview) {
      if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405);
      const text = await getAttachmentPreview({ db, actorId, boardId: decodedBoardId,
        attachmentId: decodedAttachmentId, reauthorize });
      return json(text);
    }
    const { attachment, file } = await getAttachmentForDownload({ db, actorId,
      boardId: decodedBoardId, attachmentId: decodedAttachmentId, reauthorize });
    const safeInlineImage = url.searchParams.get('inline') === '1'
      && SAFE_INLINE_IMAGE_MIMES.has(String(attachment.mimeType || '').toLowerCase());
    const headers = safeInlineImage
      ? {
          'Content-Type': attachment.mimeType,
          'Content-Length': String(attachment.size),
          'Content-Disposition': 'inline',
          ...INLINE_IMAGE_SECURITY_HEADERS
        }
      : {
          'Content-Type': 'application/octet-stream',
          'Content-Length': String(attachment.size),
          'Content-Disposition': attachmentDisposition(attachment.name),
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'private, no-store'
        };
    return new Response(request.method === 'HEAD' ? null : file, { status: 200, headers });
  } catch (error: any) {
    if (error?.status) return isPdfPreview
      ? pdfPreviewError(error.message, error.status)
      : json({ error: error.message }, error.status);
    throw error;
  }
}

async function deleteBoardAttachment(
  actorId: string,
  decodedBoardId: string,
  decodedAttachmentId: string,
  authorize: (actorId: any, boardId?: string, writable?: boolean) => any
) {
  try {
    const result = await deleteUnclaimedAttachment({ db, actorId, attachmentId: decodedAttachmentId,
      reauthorize: (actorId: any) => authorize(actorId, decodedBoardId, true) });
    return json(result);
  } catch (error: any) {
    if (error?.status) return json({ error: error.message }, error.status);
    throw error;
  }
}

function attachmentAuthorizer(request: Request, namespace: string, decodedBoardId: string) {
  return (actorId: any, boardId = decodedBoardId, writable = false) => {
    if (!getCurrentSessionUser(request, actorId)) return null;
    const access = namespace === 'owner'
      ? resolveBoardForUser(actorId, boardId)
      : getBoardAccess(actorId, boardId);
    if (!access || access.boardId !== boardId
        || (namespace === 'owner' && access.role !== 'owner')) return null;
    if (writable && (access.trashed || access.readOnly || !['owner', 'editor'].includes(access.role))) return null;
    return { ...access, actorId };
  };
}

function validAttachmentId(id: string | null) {
  return id !== null && /^att_[0-9A-Za-z_-]{16,128}$/.test(id);
}

function isAttachmentRead(method: string) {
  return method === 'GET' || method === 'HEAD';
}
