import { createHash } from 'node:crypto';
import * as oidc from 'openid-client';
import { config } from '../config';
import { db } from '../database/connection';
import { getEffectiveGoogleConfig } from '../integrations/sign-in-config';

const GOOGLE_ISSUER = new URL('https://accounts.google.com');
const STATE_TTL_MS = 10 * 60_000;
let clientConfigurationPromise: any;
let clientConfigurationKey = '';

const hash = (value: any) => createHash('sha256').update(value).digest('hex');

export const googleSignInEnabled = () => getEffectiveGoogleConfig().enabled;

export const googleRedirectUri = () => getEffectiveGoogleConfig().redirectUri;

const clientConfiguration: any = async () => {
  const google = getEffectiveGoogleConfig();
  if (!google.enabled) return null;
  // Discovery is cached until the effective client settings change.
  const key = JSON.stringify([google.clientId, google.clientSecret, google.redirectUri]);
  if (!clientConfigurationPromise || key !== clientConfigurationKey) {
    clientConfigurationKey = key;
    clientConfigurationPromise = oidc.discovery(
      GOOGLE_ISSUER,
      google.clientId,
      { redirect_uris: [google.redirectUri], response_types: ['code'], client_secret: google.clientSecret },
      undefined,
      { execute: [oidc.enableNonRepudiationChecks] }
    ).catch(error => {
      clientConfigurationPromise = null;
      throw error;
    });
  }
  return clientConfigurationPromise;
};

export const safeAuthReturnTo = (value: any) => {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return '/';
  try {
    const origin = new URL(googleRedirectUri()).origin;
    const target = new URL(value, origin);
    if (target.origin !== origin || target.username || target.password
        || ['/login', '/register', '/forgotten-password', '/reset-password', '/api/auth/google/callback'].includes(target.pathname)) return '/';
    return `${target.pathname}${target.search}${target.hash}`;
  } catch {
    return '/';
  }
};

const stateCookie = (state: any, maxAge: any) =>
  `google_oauth_state=${state}; HttpOnly; SameSite=Lax; Path=/api/auth/google/callback; Max-Age=${maxAge}${config.isProduction ? '; Secure' : ''}`;

export const clearGoogleStateCookie = () => stateCookie('', 0);

const createState = db.transaction((row, now) => {
  db.query("DELETE FROM google_auth_states WHERE datetime(expires_at) <= datetime(?)").run(now);
  if (db.query("SELECT COUNT(*) AS count FROM google_auth_states WHERE datetime(expires_at) > datetime(?)").get(now).count >= 5000) return false;
  db.query(`INSERT INTO google_auth_states
    (state_hash, code_verifier, nonce, purpose, return_to, user_id, session_hash, credential_hash, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(row.stateHash, row.codeVerifier, row.nonce, row.purpose, row.returnTo, row.userId,
      row.sessionHash, row.credentialHash, row.expiresAt);
  return true;
}).immediate;

export const startGoogleAuthorization = async ({ purpose = 'login', returnTo = '/', userId = null, sessionHash = null, credentialHash = null }: any = {}) => {
  const client = await clientConfiguration();
  if (!client) throw new Error('Google sign-in is disabled.');
  const state = oidc.randomState();
  const nonce = oidc.randomNonce();
  const codeVerifier = oidc.randomPKCECodeVerifier();
  const codeChallenge = await oidc.calculatePKCECodeChallenge(codeVerifier);
  const safeReturn = safeAuthReturnTo(returnTo);
  const expiresAt = new Date(Date.now() + STATE_TTL_MS).toISOString();
  const stateStored = createState({
    stateHash: hash(state),
    codeVerifier,
    nonce,
    purpose,
    returnTo: safeReturn,
    userId,
    sessionHash,
    credentialHash,
    expiresAt
  }, new Date().toISOString());
  if (!stateStored) throw new Error('Too many pending Google sign-ins.');
  const authorizationUrl = oidc.buildAuthorizationUrl(client, {
    redirect_uri: googleRedirectUri(),
    response_type: 'code',
    scope: 'openid email profile',
    state,
    nonce,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256'
  });
  return { authorizationUrl: authorizationUrl.href, cookie: stateCookie(state, Math.floor(STATE_TTL_MS / 1000)) };
};

const consumeState = db.transaction((stateHash, now) => {
  const row = db.query(`SELECT state_hash, code_verifier, nonce, purpose, return_to, user_id,
      session_hash, credential_hash, expires_at
    FROM google_auth_states WHERE state_hash = ? AND datetime(expires_at) > datetime(?)`)
    .get(stateHash, now);
  if (!row) return null;
  db.query('DELETE FROM google_auth_states WHERE state_hash = ?').run(stateHash);
  return row;
}).immediate;

export const finishGoogleAuthorization = async (request: any) => {
  const requestUrl = new URL(request.url);
  const returnedState = requestUrl.searchParams.get('state') || '';
  const cookieState = request.headers.get('cookie')?.split(';').map((part: any) => part.trim()).find((part: any) => part.startsWith('google_oauth_state='))?.slice('google_oauth_state='.length) || '';
  if (!returnedState || !cookieState || returnedState !== cookieState) return { error: 'invalid_state' };
  const state = consumeState(hash(returnedState), new Date().toISOString());
  if (!state) return { error: 'invalid_state' };
  if (requestUrl.searchParams.has('error')) return { state, error: 'cancelled' };

  try {
    const client = await clientConfiguration();
    const callbackUrl = new URL(googleRedirectUri());
    for (const key of ['code', 'state', 'error', 'error_description', 'error_uri', 'iss']) {
      for (const value of requestUrl.searchParams.getAll(key)) callbackUrl.searchParams.append(key, value);
    }
    const tokens = await oidc.authorizationCodeGrant(client, callbackUrl, {
      expectedState: returnedState,
      expectedNonce: state.nonce,
      pkceCodeVerifier: state.code_verifier
    });
    const claims = tokens.claims();
    if (!claims || typeof claims.sub !== 'string' || !claims.sub || claims.sub.length > 255
        || claims.email_verified !== true || typeof claims.email !== 'string') {
      return { state, error: 'invalid_identity' };
    }
    return {
      state,
      identity: {
        subject: claims.sub,
        email: claims.email.trim().toLowerCase(),
        firstName: typeof claims.given_name === 'string' && claims.given_name.trim()
          ? claims.given_name.trim().slice(0, 50) : 'Google user',
        lastName: typeof claims.family_name === 'string' ? claims.family_name.trim().slice(0, 50) : null
      }
    };
  } catch {
    return { state, error: 'invalid_response' };
  }
};

