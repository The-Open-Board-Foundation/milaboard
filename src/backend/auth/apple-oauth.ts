import { createHash, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { importPKCS8, SignJWT } from 'jose';
import * as oidc from 'openid-client';
import { config } from '../config';
import { db } from '../database/connection';
import { getEffectiveAppleConfig } from '../integrations/sign-in-config';

const APPLE_ISSUER = new URL('https://appleid.apple.com');
const STATE_TTL_MS = 10 * 60_000;
const LINK_TICKET_TTL_MS = 5 * 60_000;
const MAX_FORM_BYTES = 16 * 1024;
const STATE_COOKIE = 'apple_oauth_state';
const LINK_TICKET_COOKIE = 'apple_link_ticket';
let signingKeyPromise: any;
let signingKeySource = '';
let configurationKey = '';
let configurationPromise: any;
let configurationExpiresAt = 0;

const hash = (value: any) => createHash('sha256').update(value).digest('hex');

export const appleSignInEnabled = () => getEffectiveAppleConfig().enabled;

export const appleRedirectUri = () => getEffectiveAppleConfig().redirectUri;

const getSigningKey: any = async (apple: ReturnType<typeof getEffectiveAppleConfig>) => {
  const keySource = apple.privateKeyPath ? 'path:' + apple.privateKeyPath : 'pem:' + apple.privateKey;
  if (!signingKeyPromise || keySource !== signingKeySource) {
    signingKeySource = keySource;
    signingKeyPromise = (apple.privateKeyPath ? readFile(apple.privateKeyPath, 'utf8') : Promise.resolve(apple.privateKey))
      .then(pem => importPKCS8(pem, 'ES256'))
      .catch(error => {
        signingKeyPromise = null;
        throw error;
      });
  }
  return signingKeyPromise;
};

const createAppleClientSecret = async (apple: ReturnType<typeof getEffectiveAppleConfig>) => {
  const key = await getSigningKey(apple);
  return new SignJWT({})
    .setProtectedHeader({ alg: 'ES256', kid: apple.keyId })
    .setIssuer(apple.teamId)
    .setSubject(apple.clientId)
    .setAudience(APPLE_ISSUER.origin)
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(key);
};

const getClientConfiguration: any = async () => {
  const apple = getEffectiveAppleConfig();
  if (!apple.enabled) return null;
  const key = JSON.stringify([apple.clientId, apple.teamId, apple.keyId, apple.privateKeyPath, apple.privateKey, apple.redirectUri]);
  if (!configurationPromise || Date.now() >= configurationExpiresAt || key !== configurationKey) {
    configurationKey = key;
    configurationExpiresAt = Date.now() + 4 * 60_000;
    configurationPromise = (async () => {
      const clientSecret = await createAppleClientSecret(apple);
      return oidc.discovery(
        APPLE_ISSUER,
        apple.clientId,
        { redirect_uris: [apple.redirectUri], response_types: ['code'] },
        oidc.ClientSecretPost(clientSecret),
        { execute: [oidc.enableNonRepudiationChecks] }
      );
    })().catch(error => {
      configurationPromise = null;
      configurationExpiresAt = 0;
      throw error;
    });
  }
  return configurationPromise;
};

export const safeAppleReturnTo = (value: any) => {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return '/';
  try {
    const origin = new URL(appleRedirectUri()).origin;
    const target = new URL(value, origin);
    if (target.origin !== origin || target.username || target.password
        || ['/login', '/register', '/forgotten-password', '/reset-password', '/api/auth/apple/callback', '/api/auth/apple/link/complete'].includes(target.pathname)) return '/';
    return `${target.pathname}${target.search}${target.hash}`;
  } catch {
    return '/';
  }
};

const stateCookie = (value: any, maxAge: any) =>
  `${STATE_COOKIE}=${value}; HttpOnly; Secure; SameSite=None; Path=/api/auth/apple/callback; Max-Age=${maxAge}`;

export const clearAppleStateCookie = () => stateCookie('', 0);

export const appleLinkTicketCookie = (value: any, maxAge: any) =>
  `${LINK_TICKET_COOKIE}=${value}; HttpOnly; Secure; SameSite=Lax; Path=/api/auth/apple/link/complete; Max-Age=${maxAge}`;

export const clearAppleLinkTicketCookie = () => appleLinkTicketCookie('', 0);

const createState = db.transaction((row, now) => {
  db.query('DELETE FROM apple_auth_states WHERE datetime(expires_at) <= datetime(?)').run(now);
  if (db.query('SELECT COUNT(*) AS count FROM apple_auth_states WHERE datetime(expires_at) > datetime(?)').get(now).count >= 5000) return false;
  db.query(`INSERT INTO apple_auth_states
    (state_hash, nonce, purpose, return_to, user_id, session_hash, credential_hash, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(row.stateHash, row.nonce, row.purpose, row.returnTo, row.userId, row.sessionHash, row.credentialHash, row.expiresAt);
  return true;
}).immediate;

export const startAppleAuthorization = async ({ purpose = 'login', returnTo = '/', userId = null, sessionHash = null, credentialHash = null }: any = {}) => {
  const client = await getClientConfiguration();
  if (!client) throw new Error('Apple sign-in is disabled.');
  const state = oidc.randomState();
  const nonce = oidc.randomNonce();
  const expiresAt = new Date(Date.now() + STATE_TTL_MS).toISOString();
  if (!createState({ stateHash: hash(state), nonce, purpose, returnTo: safeAppleReturnTo(returnTo), userId,
    sessionHash, credentialHash, expiresAt }, new Date().toISOString())) {
    throw new Error('Too many pending Apple sign-ins.');
  }
  const authorizationUrl = oidc.buildAuthorizationUrl(client, {
    redirect_uri: appleRedirectUri(),
    response_type: 'code',
    response_mode: 'form_post',
    scope: 'name email',
    state,
    nonce
  });
  return { authorizationUrl: authorizationUrl.href, cookie: stateCookie(state, Math.floor(STATE_TTL_MS / 1000)) };
};

export const readAppleFormPost = async (request: any) => {
  const contentType = request.headers.get('content-type') || '';
  if (!/^application\/x-www-form-urlencoded(?:\s*;\s*charset=utf-8)?$/i.test(contentType)) return { error: 'invalid_response' };
  const contentLength = request.headers.get('content-length');
  if (contentLength && (!/^\d+$/.test(contentLength) || Number(contentLength) > MAX_FORM_BYTES)) return { error: 'invalid_response' };
  if (!request.body) return { error: 'invalid_response' };
  const encoded = await readAppleFormBody(request.body);
  if (encoded === null) return { error: 'invalid_response' };
  return parseAppleForm(encoded);
};

async function readAppleFormBody(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  const chunks: any[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_FORM_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return null;
  }
  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  let encoded;
  try { encoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return null; }
  return encoded;
}

function parseAppleForm(encoded: string) {
  if (/%(?![a-f\d]{2})/i.test(encoded)) return { error: 'invalid_response' };
  const form = new URLSearchParams(encoded);
  if (!hasValidAppleFormKeys(form)) return { error: 'invalid_response' };
  const state = form.get('state') || '';
  const code = form.get('code') || '';
  const error = form.get('error') || '';
  const errorDescription = form.get('error_description') || '';
  const userValue = form.get('user') || '';
  if (!validAppleFormValues(state, code, error, errorDescription, userValue)) return { error: 'invalid_response' };
  return { state, code, error, errorDescription, ...parseAppleProfile(userValue) };
}

function parseAppleProfile(userValue: string) {
  let firstName = '';
  let lastName = '';
  if (userValue) {
    try {
      const user = JSON.parse(userValue);
      if (user && typeof user === 'object' && !Array.isArray(user) && user.name && typeof user.name === 'object') {
        firstName = typeof user.name.firstName === 'string' && user.name.firstName.trim().length <= 50
          ? user.name.firstName.trim() : '';
        lastName = typeof user.name.lastName === 'string' && user.name.lastName.trim().length <= 50
          ? user.name.lastName.trim() : '';
      }
    } catch {
      // Apple returns this profile field only on first authorization. Invalid names do not affect identity.
    }
  }
  return { firstName, lastName };
}

const consumeState = db.transaction((stateHash, now) => {
  const row = db.query(`SELECT state_hash, nonce, purpose, return_to, user_id, session_hash, credential_hash, expires_at
    FROM apple_auth_states WHERE state_hash = ? AND datetime(expires_at) > datetime(?)`).get(stateHash, now);
  if (!row) return null;
  db.query('DELETE FROM apple_auth_states WHERE state_hash = ?').run(stateHash);
  return row;
}).immediate;

export const finishAppleAuthorization = async (form: any, cookieState: any) => {
  if (!form?.state || !cookieState || form.state !== cookieState) return { error: 'invalid_state' };
  const state = consumeState(hash(form.state), new Date().toISOString());
  if (!state) return { error: 'invalid_state' };
  if (form.error) return { state, error: 'cancelled' };
  try {
    const client = await getClientConfiguration();
    const callbackUrl = new URL(appleRedirectUri());
    callbackUrl.searchParams.set('code', form.code);
    callbackUrl.searchParams.set('state', form.state);
    const tokens = await oidc.authorizationCodeGrant(client, callbackUrl, {
      expectedState: form.state,
      expectedNonce: state.nonce,
      idTokenExpected: true
    });
    const claims = tokens.claims();
    if (!claims || typeof claims.sub !== 'string' || !claims.sub || claims.sub.length > 255) {
      return { state, error: 'invalid_identity' };
    }
    const emailVerified = claims.email_verified === true || claims.email_verified === 'true';
    const email = emailVerified && typeof claims.email === 'string' ? claims.email.trim().toLowerCase() : null;
    return {
      state,
      identity: {
        subject: claims.sub,
        email,
        firstName: form.firstName || 'Apple user',
        lastName: form.lastName || null
      }
    };
  } catch {
    return { state, error: 'invalid_response' };
  }
};

const createLinkCompletion = db.transaction((row, now) => {
  db.query('DELETE FROM apple_link_completions WHERE datetime(expires_at) <= datetime(?)').run(now);
  if (db.query('SELECT COUNT(*) AS count FROM apple_link_completions WHERE datetime(expires_at) > datetime(?)').get(now).count >= 5000) return false;
  db.query(`INSERT INTO apple_link_completions
    (ticket_hash, user_id, session_hash, credential_hash, subject, email, return_to, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(row.ticketHash, row.userId, row.sessionHash, row.credentialHash, row.subject, row.email, row.returnTo, row.expiresAt);
  return true;
}).immediate;

export const createAppleLinkCompletion = ({ state, identity }: any) => {
  const ticket = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + LINK_TICKET_TTL_MS).toISOString();
  const created = createLinkCompletion({ ticketHash: hash(ticket), userId: state.user_id,
    sessionHash: state.session_hash, credentialHash: state.credential_hash, subject: identity.subject,
    email: identity.email, returnTo: state.return_to, expiresAt }, new Date().toISOString());
  return created ? { ticket, maxAge: Math.floor(LINK_TICKET_TTL_MS / 1000) } : null;
};

export const consumeAppleLinkCompletion = db.transaction((ticket, now) => {
  if (!ticket) return null;
  const row = db.query(`SELECT ticket_hash, user_id, session_hash, credential_hash, subject, email, return_to
    FROM apple_link_completions WHERE ticket_hash = ? AND datetime(expires_at) > datetime(?)`)
    .get(hash(ticket), now);
  if (!row) return null;
  db.query('DELETE FROM apple_link_completions WHERE ticket_hash = ?').run(row.ticket_hash);
  return row;
}).immediate;

function hasValidAppleFormKeys(form: URLSearchParams) {
  const allowed = new Set<any>(['code', 'state', 'error', 'error_description', 'id_token', 'user']);
  for (const key of form.keys()) if (!allowed.has(key)) return false;
  for (const key of ['code', 'state', 'error', 'id_token', 'user']) {
    if (form.getAll(key).length > 1) return false;
  }
  return true;
}

function validAppleFormValues(state: string, code: string, error: string, errorDescription: string, userValue: string) {
  return state.length > 0 && state.length <= 256 && code.length <= 4096 && error.length <= 128
    && errorDescription.length <= 512 && userValue.length <= 4096 && Boolean(code) !== Boolean(error);
}
