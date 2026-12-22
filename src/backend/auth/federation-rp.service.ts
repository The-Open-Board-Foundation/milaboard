import { createHash, randomBytes } from 'node:crypto';
import { createLocalJWKSet, jwtVerify, type JSONWebKeySet } from 'jose';
import { authFederatedCallbackPath } from '../../shared/api/routes';
import { db } from '../database/connection';
import { parseCookies } from '../http/cookies';
import { decryptToken, encryptToken } from '../integrations/token-crypto';
import { fetchPublicJson, parsePublicUrl } from '../network/public-fetch';
import { getFederationConfig, isFederationDomainAllowed, resolveFederationIssuerOrigin } from './federation-config';
import { normalizeHandle, parseFederatedHandle } from './federation-handles';
import { isIdentityUserLocked } from './identity.service';
import { createSession } from './session.service';

const randomValue = () => randomBytes(32).toString('base64url');
const lifetime = 600;
export class FederatedInviteRequiredError extends Error {}

const invalid = () => new Error('Invalid federated sign-in.');
const stateCookie = (origin: string, value: string) =>
  `federated_state=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${value ? lifetime : 0}${origin.startsWith('https:') ? '; Secure' : ''}`;

export const clearFederatedStateCookie = (request: Request) => stateCookie(resolveFederationIssuerOrigin(request), '');

export function remoteOrigin(instance: string, localOrigin: string) {
  const { enabled, allowLocalhost } = getFederationConfig();
  if (!enabled || typeof instance !== 'string') throw invalid();
  const input = instance.trim();
  const host = input.includes('@') ? parseFederatedHandle(input, allowLocalhost)?.host : input;
  if (!host || /[?#\\]/.test(host)) throw invalid();
  const localHost = allowLocalhost && /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host);
  const scheme = localHost ? 'http://' : 'https://';
  const url = parsePublicUrl(host.includes('://') ? host : scheme + host, allowLocalhost);
  const local = allowLocalhost && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.pathname !== '/' || (!local && url.protocol !== 'https:') || url.host === new URL(localOrigin).host
      || !isFederationDomainAllowed(url.hostname)) throw invalid();
  return url.origin;
}

function safeReturn(value: unknown, origin: string) {
  if (typeof value !== 'string' || !value.startsWith('/') || value.includes('\\')) return '/';
  const url = new URL(value, origin);
  return url.origin === origin && !url.pathname.startsWith('//') && url.pathname !== authFederatedCallbackPath
    ? url.pathname + url.search + url.hash : '/';
}

function client(origin: string) {
  return { client_id: origin + '/oauth/client-metadata.json', redirect_uri: origin + authFederatedCallbackPath };
}

export function fetchOptions(issuer: string) {
  return { allowLocalhost: getFederationConfig().allowLocalhost, allowedHosts: new Set([new URL(issuer).hostname]), rejectRedirects: true };
}

export async function startFederatedLogin({ instance, returnTo }: { instance: string; returnTo?: unknown }, request: Request) {
  const origin = resolveFederationIssuerOrigin(request);
  const issuer = remoteOrigin(instance, origin);
  const discovery = await fetchPublicJson(issuer + '/.well-known/openid-configuration', fetchOptions(issuer)) as Record<string, unknown>;
  if (discovery.issuer !== issuer) throw invalid();
  function endpoint(value: unknown) {
    if (typeof value !== 'string' || value.includes('#')) throw invalid();
    const url = parsePublicUrl(value, getFederationConfig().allowLocalhost);
    if (url.origin !== issuer) throw invalid();
    return url;
  }
  const authorize = endpoint(discovery.authorization_endpoint);
  const state = randomValue();
  const nonce = randomValue();
  const verifier = randomValue();
  const transaction = {
    origin, issuer, state, nonce, verifier, expires: Date.now() + lifetime * 1000,
    returnTo: safeReturn(returnTo, origin), tokenEndpoint: endpoint(discovery.token_endpoint).href,
    jwksUri: endpoint(discovery.jwks_uri).href
  };
  const encrypted = encryptToken(JSON.stringify(transaction));
  const value = Buffer.from(JSON.stringify(encrypted)).toString('base64url');
  if (value.length > 3800) throw invalid();
  for (const [key, param] of Object.entries({
    ...client(origin), response_type: 'code', scope: 'openid profile', state, nonce,
    code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url')
  })) authorize.searchParams.set(key, param);
  return { authorizeUrl: authorize.href, setCookieHeader: stateCookie(origin, value) };
}

function signIn(issuer: string, subject: string, username: string, name: string) {
  return db.transaction(() => {
    const handle = username + '@' + new URL(issuer).host;
    const identity = db.query('SELECT user_id FROM federated_identities WHERE issuer = ? AND subject = ?').get(issuer, subject);
    const userId = identity?.user_id ?? crypto.randomUUID();
    if (identity) {
      if (isIdentityUserLocked(userId)) throw invalid();
      db.query(`UPDATE federated_identities SET handle = ?, display_name = ?, last_login_at = CURRENT_TIMESTAMP
        WHERE issuer = ? AND subject = ?`).run(handle, name, issuer, subject);
    } else {
      const invite = db.query(`SELECT 1 FROM board_invites
        WHERE invited_handle = ? COLLATE NOCASE AND accepted_at IS NULL AND revoked_at IS NULL
          AND datetime(expires_at) > datetime('now') LIMIT 1`).get(handle);
      if (!invite) throw new FederatedInviteRequiredError();
      const [first, ...last] = name.split(/\s+/);
      db.query(`INSERT INTO users (id, account_type, email, password_hash, first_name, last_name)
        VALUES (?, 'federated', ?, '!federated', ?, ?)`)
        .run(userId, `federated+${crypto.randomUUID()}@federated.invalid`, first, last.join(' '));
      db.query(`INSERT INTO federated_identities (issuer, subject, user_id, handle, display_name)
        VALUES (?, ?, ?, ?, ?)`).run(issuer, subject, userId, handle, name);
    }
    return createSession(userId).cookie;
  }).immediate();
}

export async function completeFederatedLogin(request: Request) {
  const params = new URL(request.url).searchParams;
  const code = params.get('code');
  const value = parseCookies(request.headers.get('cookie')).federated_state;
  if (!value || !code || params.has('error')) throw invalid();
  const tx = JSON.parse(decryptToken(JSON.parse(Buffer.from(value, 'base64url').toString())));
  const origin = resolveFederationIssuerOrigin(request);
  if (tx.origin !== origin || !(tx.expires > Date.now()) || tx.state !== params.get('state')) throw invalid();
  const issuer = remoteOrigin(tx.issuer, origin);
  const options = fetchOptions(issuer);
  const formBody = new URLSearchParams({
    ...client(origin), grant_type: 'authorization_code', code, code_verifier: tx.verifier
  }).toString();
  const tokens = await fetchPublicJson(tx.tokenEndpoint, { ...options, formBody }) as Record<string, unknown>;
  if (typeof tokens.id_token !== 'string') throw invalid();
  const keys = await fetchPublicJson(tx.jwksUri, options) as JSONWebKeySet;
  const { payload } = await jwtVerify(tokens.id_token, createLocalJWKSet(keys), {
    issuer, audience: client(origin).client_id, algorithms: ['ES256'], requiredClaims: ['exp', 'iat', 'sub']
  });
  const username = typeof payload.preferred_username === 'string' && normalizeHandle(payload.preferred_username);
  if (!username || typeof payload.sub !== 'string' || !payload.sub.trim() || payload.nonce !== tx.nonce) throw invalid();
  const name = typeof payload.name === 'string' && payload.name.trim() || username;
  return { cookie: signIn(issuer, payload.sub, username, name), returnTo: safeReturn(tx.returnTo, origin) };
}
