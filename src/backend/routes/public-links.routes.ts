import { config } from '../config';
import { readJson, safeDecodeURIComponent } from '../http/request';
import { parseCookies } from '../http/cookies';
import { json } from '../http/responses';
import { attachmentDisposition } from '../files/attachment.service';
import {
  getPublicBoardPayload, getPublicFileForDownload, getPublicFilePreview, publicTokenIsValid,
  publicLinkCookieName, hashPublicLinkSessionToken, publicLinkPasswordStatus, publicLinkSessionIsValid, unlockPublicLink,
  publicBoardIsInScope, publicFileIsInScope, getPublicPdfPreview
} from '../boards/public-links.service';

export async function handlePublicLinkRoutes(request: Request, url: URL, options: {
  clientIp: () => string;
  isRateLimited: (key: string) => boolean;
  clearRateLimit: (key: string) => void;
  pdfPreviewError: (message: any, status: any, extra?: Record<string, any>) => Response;
  pdfPreviewResponse: (result: any) => Response;
}) {
  const { isRateLimited, clearRateLimit, pdfPreviewError, pdfPreviewResponse } = options;
  const isProduction = config.isProduction;
    const publicUnlockMatch = url.pathname.match(/^\/api\/public\/([^/]+)\/unlock$/);
    if (publicUnlockMatch) {
      if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405, { 'Referrer-Policy': 'no-referrer' });
      const token = safeDecodeURIComponent(publicUnlockMatch[1]);
      if (!publicTokenIsValid(token)) return json({ error: 'Link was not found.' }, 404, { 'Referrer-Policy': 'no-referrer' });
      const ip = options.clientIp();
      const limitedByIp = isRateLimited(`public-link-unlock-ip:${ip}`);
      const limitedByPair = isRateLimited(`public-link-unlock-link:${ip}:${token}`);
      if (limitedByIp || limitedByPair) return json({ error: 'Too many attempts. Try again in a few minutes.' }, 429, { 'Referrer-Policy': 'no-referrer' });
      const parsed = await readJson(request, 1024);
      if (parsed.error) return json({ error: parsed.error }, parsed.status, { 'Referrer-Policy': 'no-referrer' });
      if (!parsed.body || Array.isArray(parsed.body) || Object.keys(parsed.body).length !== 1
          || !Object.hasOwn(parsed.body, 'password') || typeof parsed.body.password !== 'string'
          || parsed.body.password.length < 1 || parsed.body.password.length > 128) {
        return json({ error: 'A password from 1 to 128 characters is required.' }, 400, { 'Referrer-Policy': 'no-referrer' });
      }
      const unlocked = await unlockPublicLink(token, parsed.body.password);
      if (unlocked.status === 'invalid') return json({ error: 'Link was not found.' }, 404, { 'Referrer-Policy': 'no-referrer' });
      if (unlocked.status === 'unprotected') return json({ error: 'This link does not require a password.' }, 409, { 'Referrer-Policy': 'no-referrer' });
      if (unlocked.status !== 'ok') return json({ error: 'Incorrect password.', code: 'PUBLIC_LINK_PASSWORD_INCORRECT' }, 401, { 'Referrer-Policy': 'no-referrer' });
      clearRateLimit(`public-link-unlock-ip:${ip}`);
      clearRateLimit(`public-link-unlock-link:${ip}:${token}`);
      const cookie = `${publicLinkCookieName(token)}=${unlocked.sessionToken}; HttpOnly; SameSite=Lax; Path=/api/public/${token}; Max-Age=86400${isProduction ? '; Secure' : ''}`;
      const response = json({ ok: true }, 200, { 'Referrer-Policy': 'no-referrer' });
      response.headers.append('Set-Cookie', cookie);
      return response;
    }

    const publicReadMatch = url.pathname.match(/^\/api\/public\/([^/]+)(?:\/boards\/([^/]+)|\/files\/([^/]+)(\/preview(?:\/pdf)?)?)?$/);
    if (publicReadMatch) {
      const token = safeDecodeURIComponent(publicReadMatch[1]);
      if (!publicTokenIsValid(token)) return publicReadMatch[4] === '/preview/pdf'
        ? pdfPreviewError('Link was not found.', 404)
        : json({ error: 'Link was not found.' }, 404, { 'Referrer-Policy': 'no-referrer' });
      if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405, { 'Referrer-Policy': 'no-referrer' });
      const cookieToken = parseCookies(request.headers.get('cookie'))[publicLinkCookieName(token)];
      const sessionHash = cookieToken ? hashPublicLinkSessionToken(cookieToken) : null;
      const passwordStatus = publicLinkPasswordStatus(token);
      if (passwordStatus.status === 'invalid') return publicReadMatch[4] === '/preview/pdf'
        ? pdfPreviewError('Link was not found.', 404)
        : json({ error: 'Link was not found.' }, 404, { 'Referrer-Policy': 'no-referrer' });
      if (passwordStatus.status === 'protected' && !publicLinkSessionIsValid(token, sessionHash)) {
        return publicReadMatch[4] === '/preview/pdf'
          ? pdfPreviewError('A password is required.', 401, { code: 'PUBLIC_LINK_PASSWORD_REQUIRED' })
          : json({ error: 'A password is required.', code: 'PUBLIC_LINK_PASSWORD_REQUIRED' }, 401, { 'Referrer-Policy': 'no-referrer' });
      }
      const boardId = publicReadMatch[2] ? safeDecodeURIComponent(publicReadMatch[2]) : undefined;
      const itemId = publicReadMatch[3] ? safeDecodeURIComponent(publicReadMatch[3]) : undefined;
      if ((publicReadMatch[2] && (!boardId || !publicBoardIsInScope(token, boardId)))
          || (publicReadMatch[3] && (!itemId || !publicFileIsInScope(token, itemId)))) {
        return publicReadMatch[4] === '/preview/pdf'
          ? pdfPreviewError('File was not found.', 404)
          : json({ error: publicReadMatch[2] ? 'Board was not found.' : 'File was not found.' }, 404, { 'Referrer-Policy': 'no-referrer' });
      }
      try {
        if (publicReadMatch[3]) {
          if (publicReadMatch[4] === '/preview/pdf') {
            const result = await getPublicPdfPreview(token, itemId, sessionHash);
            if (!result) {
              if (publicFileIsInScope(token, itemId) && publicLinkPasswordStatus(token).status === 'protected'
                  && !publicLinkSessionIsValid(token, sessionHash)) {
                return pdfPreviewError('A password is required.', 401, { code: 'PUBLIC_LINK_PASSWORD_REQUIRED' });
              }
              return pdfPreviewError('File was not found.', 404);
            }
            return pdfPreviewResponse(result);
          }
          if (publicReadMatch[4] === '/preview') {
            const preview = await getPublicFilePreview(token, itemId, sessionHash);
            if (!preview) {
              if (publicFileIsInScope(token, itemId) && publicLinkPasswordStatus(token).status === 'protected'
                  && !publicLinkSessionIsValid(token, sessionHash)) {
                return json({ error: 'A password is required.', code: 'PUBLIC_LINK_PASSWORD_REQUIRED' }, 401, { 'Referrer-Policy': 'no-referrer' });
              }
              return json({ error: 'File was not found.' }, 404, { 'Referrer-Policy': 'no-referrer' });
            }
            return json(preview, 200, { 'Referrer-Policy': 'no-referrer' });
          }
          const result = await getPublicFileForDownload(token, itemId, sessionHash);
          if (!result) {
            if (publicFileIsInScope(token, itemId) && publicLinkPasswordStatus(token).status === 'protected'
                && !publicLinkSessionIsValid(token, sessionHash)) {
              return json({ error: 'A password is required.', code: 'PUBLIC_LINK_PASSWORD_REQUIRED' }, 401, { 'Referrer-Policy': 'no-referrer' });
            }
            return json({ error: 'File was not found.' }, 404, { 'Referrer-Policy': 'no-referrer' });
          }
          return new Response(result.file, { status: 200, headers: {
            'Content-Type': 'application/octet-stream',
            'Content-Length': String(result.attachment.size),
            'Content-Disposition': attachmentDisposition(result.attachment.name),
            'X-Content-Type-Options': 'nosniff',
            'X-Frame-Options': 'DENY',
            'Referrer-Policy': 'no-referrer',
            'Cache-Control': 'no-store'
          } });
        }
        const payload = getPublicBoardPayload(token, boardId, sessionHash);
        return payload ? json(payload, 200, { 'Referrer-Policy': 'no-referrer' })
          : json({ error: 'Board was not found.' }, 404, { 'Referrer-Policy': 'no-referrer' });
      } catch (error: any) {
        if (error?.status === 413) return publicReadMatch[4] === '/preview/pdf'
          ? pdfPreviewError(error.message, 413)
          : json({ error: error.message }, 413,
            { 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
        if (itemId && (error?.status === 404 || error?.status === 401)
            && publicFileIsInScope(token, itemId)
            && publicLinkPasswordStatus(token).status === 'protected'
            && !publicLinkSessionIsValid(token, sessionHash)) {
          return publicReadMatch[4] === '/preview/pdf'
            ? pdfPreviewError('A password is required.', 401, { code: 'PUBLIC_LINK_PASSWORD_REQUIRED' })
            : json({ error: 'A password is required.', code: 'PUBLIC_LINK_PASSWORD_REQUIRED' }, 401, { 'Referrer-Policy': 'no-referrer' });
        }
        if (publicReadMatch[4] === '/preview/pdf' && error?.status === 404) {
          return pdfPreviewError('File was not found.', 404);
        }
        if (error?.status === 404) return json({ error: 'Board was not found.' }, 404, { 'Referrer-Policy': 'no-referrer' });
        throw error;
      }
    }

    if (url.pathname.startsWith('/api/public/')) {
      return json({ error: request.method === 'GET' ? 'Not found.' : 'Method not allowed.' }, request.method === 'GET' ? 404 : 405,
        { 'Referrer-Policy': 'no-referrer' });
    }

}
