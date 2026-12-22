import { randomUUID } from 'node:crypto';
import { buildAuthPayload } from '../auth/auth-payload';
import {
  clearSessionCookie,
  createSession,
  getClipperSessionHash,
  getClipperSessionUser,
  getCurrentClipperSessionUser
} from '../auth/session.service';
import { revalidateConnections } from '../boards/realtime';
import { db } from '../database/connection';
import { deleteUnclaimedAttachment, uploadAttachment } from '../files/attachment.service';
import { readJson } from '../http/request';
import { json } from '../http/responses';
import { validateEmail } from '../validation';
import {
  clipColorItem,
  clipImageItem,
  clipLinkItem,
  clipNoteItem,
  listClipperBoards,
  resolveWritableClipperBoard
} from '../clipper/clipper.service';

const EXTENSION_ORIGIN_PATTERN = /^(?:chrome-extension|moz-extension|safari-web-extension):\/\/[A-Za-z0-9._-]+$/;

export const isClipperPath = (pathname: string) =>
  pathname === '/api/clipper' || pathname.startsWith('/api/clipper/');

export const isExtensionOrigin = (origin: string | null) =>
  typeof origin === 'string' && EXTENSION_ORIGIN_PATTERN.test(origin);

export const isAllowedClipperOrigin = (
  origin: string | null,
  requestHost: string | null,
  configuredOrigin: string | null,
  developmentOrigins: Set<string>,
  isProduction: boolean
) => {
  if (!origin) return true;
  if (isExtensionOrigin(origin)) return true;
  if (configuredOrigin && origin === configuredOrigin) return true;
  if (!isProduction && (developmentOrigins.has(origin) || (requestHost && origin === `http://${requestHost}`))) {
    return true;
  }
  return false;
};

function withCors(response: Response, origin: string | null) {
  if (!isExtensionOrigin(origin)) return response;
  const headers = new Headers(response.headers);
  headers.set('Access-Control-Allow-Origin', origin!);
  headers.set('Access-Control-Allow-Credentials', 'true');
  const vary = headers.get('Vary');
  headers.set('Vary', vary ? `${vary}, Origin` : 'Origin');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

function preflightResponse(origin: string | null) {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Milaboard-Clipper, X-File-Name, X-File-Media-Type, X-Upload-Id',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin'
  };
  if (isExtensionOrigin(origin)) {
    headers['Access-Control-Allow-Origin'] = origin!;
    headers['Access-Control-Allow-Credentials'] = 'true';
  }
  return new Response(null, { status: 204, headers });
}

const boundedString = (value: unknown, max = 128) =>
  typeof value === 'string' && value.length <= max ? value : null;

type ClipperRouteConfig = {
  maxFileBytes: number;
  maxBoardRequestBytes: number;
};

function clipperProfile(request: Request, respond: (response: Response) => Response, config: ClipperRouteConfig) {
  if (request.method !== 'GET') return respond(json({ error: 'Method not allowed.' }, 405));
  const user = getClipperSessionUser(request);
  if (!user) return respond(json({ error: 'Unauthorized' }, 401));
  return respond(json({
    ...buildAuthPayload(user),
    maxFileBytes: config.maxFileBytes,
    appName: 'Milaboard'
  }));
}

async function clipperLogin(request: Request, respond: (response: Response) => Response, config: ClipperRouteConfig, clientIp: () => string, isRateLimited: (key: string) => boolean, clearRateLimit: (key: string) => void) {
  if (request.method !== 'POST') return respond(json({ error: 'Method not allowed.' }, 405));
  const parsed = await readJson(request);
  if (parsed.error) return respond(json({ error: parsed.error }, parsed.status));
  const body = parsed.body;
  const email = boundedString(body?.email, 254)?.trim().toLowerCase() || '';
  const password = boundedString(body?.password) || '';
  const rateLimitKey = `login:${clientIp()}:${email}`;
  if (isRateLimited(rateLimitKey)) {
    return respond(json({ error: 'Too many attempts. Try again in a few minutes.' }, 429));
  }

  const emailError = validateEmail(email);
  if (emailError) return respond(json({ error: emailError }, 400));
  if (!password) return respond(json({ error: 'Password is required.' }, 400));

  const user = db.query(`SELECT users.id, users.email, users.first_name, users.last_name, users.password_hash,
      (SELECT id FROM boards_v2 h WHERE h.owner_user_id = users.id AND h.kind = 'home') AS home_board_id,
      users.settings_json FROM users WHERE email = ? COLLATE NOCASE AND users.account_type = 'local'
      AND NOT EXISTS (SELECT 1 FROM account_security_locks l WHERE l.user_id = users.id) LIMIT 1`)
    .get(email) as any;

  if (!user || !await Bun.password.verify(password, user.password_hash)) {
    return respond(json({ error: 'Invalid email or password.' }, 401));
  }

  const login = db.transaction(() => {
    const current = db.query(`SELECT users.id, users.email, users.first_name, users.last_name, users.password_hash,
        (SELECT id FROM boards_v2 h WHERE h.owner_user_id = users.id AND h.kind = 'home') AS home_board_id,
        users.settings_json FROM users WHERE id = ? AND password_hash = ? AND email = ? COLLATE NOCASE AND users.account_type = 'local'
        AND NOT EXISTS (SELECT 1 FROM account_security_locks l WHERE l.user_id = users.id) LIMIT 1`)
      .get(user.id, user.password_hash, email) as any;
    if (!current) return null;
    return { user: current, ...createSession(current.id) };
  }).immediate();

  if (!login) return respond(json({ error: 'Invalid email or password.' }, 401));
  clearRateLimit(rateLimitKey);
  return respond(json(
    {
      ok: true,
      token: login.token,
      ...buildAuthPayload(login.user),
      maxFileBytes: config.maxFileBytes
    },
    200,
    { 'Set-Cookie': login.cookie }
  ));
}

function clipperLogout(request: Request, respond: (response: Response) => Response) {
  if (request.method !== 'POST') return respond(json({ error: 'Method not allowed.' }, 405));
  const sessionHash = getClipperSessionHash(request);
  if (sessionHash) {
    db.query('DELETE FROM sessions WHERE id = ?').run(sessionHash);
    revalidateConnections();
  }
  return respond(json({ ok: true }, 200, { 'Set-Cookie': clearSessionCookie() }));
}

function clipperBoards(request: Request, respond: (response: Response) => Response, url: URL) {
  if (request.method !== 'GET') return respond(json({ error: 'Method not allowed.' }, 405));
  const user = getClipperSessionUser(request);
  if (!user) return respond(json({ error: 'Unauthorized' }, 401));
  const rawLimit = url.searchParams.get('limit');
  const limit = rawLimit === null ? 25 : Number(rawLimit);
  try {
    return respond(json(listClipperBoards(user.user_id, {
      q: url.searchParams.get('q') ?? '',
      limit
    })));
  } catch (error: any) {
    if (error?.status) return respond(json({ error: error.message }, error.status));
    throw error;
  }
}

async function clipItem(request: Request, respond: (response: Response) => Response, config: ClipperRouteConfig) {
  if (request.method !== 'POST') return respond(json({ error: 'Method not allowed.' }, 405));
  const user = getClipperSessionUser(request);
  if (!user) return respond(json({ error: 'Unauthorized' }, 401));
  const parsed = await readJson(request, config.maxBoardRequestBytes);
  if (parsed.error) return respond(json({ error: parsed.error }, parsed.status));
  if (!getCurrentClipperSessionUser(request, user.user_id)) {
    return respond(json({ error: 'Unauthorized' }, 401));
  }
  const body = parsed.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return respond(json({ error: 'Invalid clip request.' }, 400));
  }
  try {
    if (body.kind === 'note') {
      return respond(json(clipNoteItem(user.user_id, body), 201));
    }
    if (body.kind === 'link') {
      return respond(json(await clipLinkItem(user.user_id, body), 201));
    }
    if (body.kind === 'color') {
      return respond(json(clipColorItem(user.user_id, body), 201));
    }
    return respond(json({ error: 'Unsupported clip kind.' }, 400));
  } catch (error: any) {
    if (error?.status) return respond(json({ error: error.message }, error.status));
    throw error;
  }
}

function readClipImageMetadata(url: URL) {
  const requestedBoardId = url.searchParams.get('boardId') || 'home';
  const section = url.searchParams.get('section') || 'unsorted';
  const title = url.searchParams.get('title') || '';
  const caption = url.searchParams.get('caption') || '';
  const sourceUrl = url.searchParams.get('sourceUrl') || '';
  const sourceTitle = url.searchParams.get('sourceTitle') || '';
  const rawWidth = url.searchParams.get('width');
  const rawHeight = url.searchParams.get('height');
  const naturalWidth = rawWidth !== null ? Number(rawWidth) : undefined;
  const naturalHeight = rawHeight !== null ? Number(rawHeight) : undefined;

  return { requestedBoardId, section, title, caption, sourceUrl, sourceTitle, naturalWidth, naturalHeight };
}

async function clipImage(request: Request, respond: (response: Response) => Response, url: URL) {
  if (request.method !== 'POST') return respond(json({ error: 'Method not allowed.' }, 405));
  const user = getClipperSessionUser(request);
  if (!user) return respond(json({ error: 'Unauthorized' }, 401));
  const { requestedBoardId, ...metadata } = readClipImageMetadata(url);

  const rawHeaderFilename = request.headers.get('x-file-name') || '';
  let filename: string;
  if (rawHeaderFilename) {
    try {
      filename = decodeURIComponent(rawHeaderFilename);
    } catch {
      return respond(json({ error: 'The file name is invalid.' }, 400));
    }
  } else {
    filename = url.searchParams.get('filename') || 'clipped-image.png';
  }

  let target: ReturnType<typeof resolveWritableClipperBoard>;
  try {
    target = resolveWritableClipperBoard(user.user_id, requestedBoardId);
  } catch (error: any) {
    if (error?.status) return respond(json({ error: error.message }, error.status));
    throw error;
  }

  const reauthorize = (actorId: string, boardId = target.boardId) => {
    if (!getCurrentClipperSessionUser(request, actorId)) return null;
    try {
      const resolved = resolveWritableClipperBoard(actorId, boardId);
      if (resolved.boardId !== target.boardId) return null;
      return {
        boardId: resolved.boardId,
        ownerId: resolved.ownerId,
        role: resolved.role,
        trashed: false,
        readOnly: false,
        actorId
      };
    } catch {
      return null;
    }
  };

  const uploadKey = request.headers.get('x-upload-id') || randomUUID();
  let uploaded: Awaited<ReturnType<typeof uploadAttachment>>;
  try {
    uploaded = await uploadAttachment({
      db,
      actorId: user.user_id,
      boardId: target.boardId,
      uploadKey,
      filename,
      request,
      reauthorize
    });
  } catch (error: any) {
    if (error?.status) return respond(json({ error: error.message }, error.status));
    throw error;
  }

  try {
    const result = clipImageItem(user.user_id, {
      boardId: target.boardId,
      ...metadata,
      attachment: uploaded.attachment
    });
    return respond(json(result, 201));
  } catch (error: any) {
    await deleteUnclaimedAttachment({
      db,
      actorId: user.user_id,
      attachmentId: uploaded.attachment.id,
      reauthorize
    }).catch(() => {});
    if (error?.status) return respond(json({ error: error.message }, error.status));
    throw error;
  }
}

export async function handleClipperRoutes(
  request: Request,
  url: URL,
  {
    config,
    clientIp,
    isRateLimited,
    clearRateLimit
  }: {
    config: ClipperRouteConfig;
    clientIp: () => string;
    isRateLimited: (key: string) => boolean;
    clearRateLimit: (key: string) => void;
  }
): Promise<Response | undefined> {
  if (!isClipperPath(url.pathname)) return undefined;

  const origin = request.headers.get('origin');
  if (request.method === 'OPTIONS') {
    return preflightResponse(origin);
  }

  const respond = (response: Response) => withCors(response, origin);

  if (request.method === 'POST' && request.headers.get('x-milaboard-clipper') !== '1') {
    return respond(json({ error: 'Missing X-Milaboard-Clipper header.' }, 403));
  }

  if (url.pathname === '/api/clipper/me') {
    return clipperProfile(request, respond, config);
  }

  if (url.pathname === '/api/clipper/auth/login') {
    return clipperLogin(request, respond, config, clientIp, isRateLimited, clearRateLimit);
  }

  if (url.pathname === '/api/clipper/auth/logout') {
    return clipperLogout(request, respond);
  }

  if (url.pathname === '/api/clipper/boards') {
    return clipperBoards(request, respond, url);
  }

  if (url.pathname === '/api/clipper/clip') {
    return clipItem(request, respond, config);
  }

  if (url.pathname === '/api/clipper/clip-image') {
    return clipImage(request, respond, url);
  }

  return respond(json({ error: 'Not found.' }, 404));
}
