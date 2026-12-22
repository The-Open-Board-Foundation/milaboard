import { createHmac, timingSafeEqual } from 'node:crypto';
import { getFederationConfig, resolveFederationIssuerOrigin } from '../auth/federation-config';
import {
  createAuthorizationCode, exchangeAuthorizationCode, getClientMetadataDocument, getOpenIdConfiguration,
  localIdentity, validateAuthorization, validateRemoteClient
} from '../auth/federation-idp.service';
import { getFederationPublicJwks } from '../auth/federation-keys';
import { getSessionHash, getSessionUser } from '../auth/session.service';
import { json } from '../http/responses';

const paths = new Set([
  '/.well-known/openid-configuration', '/.well-known/jwks.json', '/oauth/client-metadata.json',
  '/oauth/authorize', '/oauth/token'
]);
const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };
const redirect = (location: string) => new Response(null, { status: 303, headers: { ...headers, Location: location } });
const invalid = () => json({ error: 'invalid_request' }, 400);
const forbidden = () => json({ error: 'access_denied' }, 403);

async function readParams(request: Request) {
  const type = request.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (!request.body || !['application/json', 'application/x-www-form-urlencoded'].includes(type || '')) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 16384) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const text = Buffer.concat(chunks).toString();
  if (type !== 'application/json') return new URLSearchParams(text);
  const data = JSON.parse(text);
  if (!data || typeof data !== 'object' || Array.isArray(data)
      || Object.values(data).some(value => typeof value !== 'string')) return null;
  return new URLSearchParams(data);
}

function escapeHtml(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function consent(host: string, handle: string, csrf: string) {
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Sign in with Milaboard</title>
<style>
:root{color-scheme:light;--surface:#fff;--page:#f4f5f7;--ink:#192136}
@media(prefers-color-scheme:dark){:root{color-scheme:dark;--surface:#222633;--page:#141722;--ink:#f4f5f7}}
body{margin:0;display:grid;place-items:center;min-height:100vh;background:var(--page);color:var(--ink);font:1rem/1.5 system-ui}
main{max-width:26rem;margin:1rem;padding:2rem;background:var(--surface);border-radius:1rem;overflow-wrap:anywhere}
h1{font-size:1.4rem;margin:0}form{display:flex;gap:.75rem;margin-top:1.5rem}
button{flex:1;padding:.6rem;border:1px solid;border-radius:.5rem;font:inherit;cursor:pointer}
button:last-child{background:#3456c4;color:white;border-color:#3456c4}
</style></head><body><main><h1>Sign in with Milaboard</h1>
<p>Share your name and handle <strong>@${escapeHtml(handle)}</strong> with <strong>${escapeHtml(host)}</strong>?</p>
<form method="post"><input type="hidden" name="csrf" value="${csrf}">
<button name="decision" value="deny">Deny</button><button name="decision" value="allow">Allow</button>
</form></main></body></html>`, { headers: {
    ...headers, 'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"
  } });
}

async function authorize(request: Request, url: URL, issuer: string) {
  const post = request.method === 'POST';
  const params = url.searchParams;
  const csrf = createHmac('sha256', getSessionHash(request)).update(url.pathname + url.search).digest('base64url');
  let decision;
  if (post) {
    if (request.headers.get('origin') !== issuer || !getSessionUser(request)) return forbidden();
    const body = await readParams(request).catch(() => null);
    const supplied = Buffer.from(body?.get('csrf') || '');
    if (supplied.length !== csrf.length || !timingSafeEqual(supplied, Buffer.from(csrf))) return forbidden();
    decision = body?.get('decision');
    if (decision !== 'allow' && decision !== 'deny') return invalid();
  }
  let host;
  let target;
  try {
    const { clientId, redirectUri } = validateAuthorization(params);
    host = await validateRemoteClient(clientId, redirectUri);
    target = new URL(redirectUri);
  } catch { return invalid(); }
  const session = getSessionUser(request);
  const user = session && localIdentity(session.user_id);
  if (!user) return post ? forbidden() : redirect('/login?returnTo=' + encodeURIComponent(url.pathname + url.search));
  if (!post) return consent(host, user.handle, csrf);
  if (decision === 'deny') target.searchParams.set('error', 'access_denied');
  else target.searchParams.set('code', createAuthorizationCode(user.id, params));
  if (params.has('state')) target.searchParams.set('state', params.get('state')!);
  return redirect(target.href);
}

export async function handleFederationIdpRoutes(
  request: Request, url: URL, clientIp: () => string, limited: (key: string) => boolean
) {
  if (!paths.has(url.pathname)) return null;
  if (!getFederationConfig().enabled) return json({ error: 'Not found.' }, 404);
  const issuer = resolveFederationIssuerOrigin(request);
  if (request.method === 'GET') {
    if (url.pathname === '/.well-known/openid-configuration') return json(getOpenIdConfiguration(issuer));
    if (url.pathname === '/.well-known/jwks.json') return json(await getFederationPublicJwks());
    if (url.pathname === '/oauth/client-metadata.json') return json(getClientMetadataDocument(issuer));
  }
  if (url.pathname === '/oauth/authorize' && ['GET', 'POST'].includes(request.method)) {
    if (limited('oauth-authorize:' + clientIp())) return json({ error: 'slow_down' }, 429);
    return authorize(request, url, issuer);
  }
  if (url.pathname === '/oauth/token' && request.method === 'POST') {
    if (limited('oauth-token:' + clientIp())) return json({ error: 'slow_down' }, 429);
    const params = await readParams(request).catch(() => null);
    if (!params) return invalid();
    if (params.get('grant_type') !== 'authorization_code') return json({ error: 'unsupported_grant_type' }, 400);
    const result = await exchangeAuthorizationCode(issuer, params);
    return result ? json(result) : json({ error: 'invalid_grant' }, 400);
  }
  return json({ error: 'Method not allowed.' }, 405);
}
