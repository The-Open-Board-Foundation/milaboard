import { createHash, randomBytes } from 'node:crypto';
import { SignJWT } from 'jose';
import { db } from '../database/connection';
import { fetchPublicJson, parsePublicUrl } from '../network/public-fetch';
import { getFederationConfig, isFederationDomainAllowed } from './federation-config';
import { ensureLocalHandle } from './federation-handles';
import { getOrCreateFederationSigningKey } from './federation-keys';

export function getOpenIdConfiguration(issuer: string) {
  return {
    issuer,
    authorization_endpoint: issuer + '/oauth/authorize',
    token_endpoint: issuer + '/oauth/token',
    jwks_uri: issuer + '/.well-known/jwks.json',
    federation_inbox_endpoint: issuer + '/api/federation/inbox',
    response_types_supported: ['code'],
    subject_types_supported: ['public'],
    id_token_signing_alg_values_supported: ['ES256'],
    scopes_supported: ['openid', 'profile'],
    token_endpoint_auth_methods_supported: ['none'],
    code_challenge_methods_supported: ['S256'],
    client_id_metadata_document_supported: true
  };
}

export function getClientMetadataDocument(issuer: string) {
  return {
    client_id: issuer + '/oauth/client-metadata.json',
    client_name: 'Milaboard',
    redirect_uris: [issuer + '/api/auth/federated/callback'],
    grant_types: ['authorization_code'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none'
  };
}

export async function validateRemoteClient(clientId: string, redirectUri: string) {
  const { allowLocalhost } = getFederationConfig();
  const client = parsePublicUrl(clientId, allowLocalhost);
  const redirect = new URL(redirectUri);
  const local = allowLocalhost && ['localhost', '127.0.0.1', '[::1]'].includes(client.hostname);
  if ((!local && client.protocol !== 'https:') || !isFederationDomainAllowed(client.hostname)
      || clientId.includes('#') || redirectUri.includes('#') || redirect.username || redirect.password
      || redirect.protocol !== client.protocol || redirect.origin !== client.origin) throw new Error('Invalid client.');
  const metadata = await fetchPublicJson(clientId, { allowLocalhost, allowedHosts: new Set([client.hostname]) }) as Record<string, unknown> | null;
  if (metadata?.client_id !== clientId || !Array.isArray(metadata.redirect_uris)
      || !metadata.redirect_uris.includes(redirectUri)) throw new Error('Invalid client metadata.');
  return client.host;
}

export function localIdentity(userId: string) {
  const user = db.query(`SELECT id, first_name, last_name FROM users WHERE id = ? AND account_type = 'local'
    AND NOT EXISTS (SELECT 1 FROM account_security_locks WHERE user_id = users.id)`).get(userId);
  if (!user) return null;
  const handle = ensureLocalHandle(db, userId);
  return { id: user.id, handle, name: [user.first_name, user.last_name].filter(Boolean).join(' ').trim() || handle };
}

export function validateAuthorization(params: URLSearchParams) {
  const challenge = params.get('code_challenge');
  const scope = params.get('scope');
  const clientId = params.get('client_id');
  const redirectUri = params.get('redirect_uri');
  if (params.get('response_type') !== 'code' || params.get('code_challenge_method') !== 'S256'
      || !challenge?.trim() || !scope?.split(/\s+/).includes('openid') || !clientId || !redirectUri) {
    throw new Error('Invalid authorization request.');
  }
  return { challenge, scope, clientId, redirectUri };
}

const hash = (value: string) => createHash('sha256').update(value);

export function createAuthorizationCode(userId: string, params: URLSearchParams) {
  const { challenge, scope, clientId, redirectUri } = validateAuthorization(params);
  if (!localIdentity(userId)) throw new Error('Invalid account.');
  const code = randomBytes(32).toString('base64url');
  db.query('DELETE FROM oauth_auth_codes WHERE expires_at <= CURRENT_TIMESTAMP').run();
  db.query(`INSERT INTO oauth_auth_codes (code_hash, client_id, redirect_uri, user_id, code_challenge, nonce, scope, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now', '+60 seconds'))`)
    .run(hash(code).digest('hex'), clientId, redirectUri, userId, challenge, params.get('nonce'), scope);
  return code;
}

export async function exchangeAuthorizationCode(issuer: string, params: URLSearchParams) {
  const code = params.get('code');
  const verifier = params.get('code_verifier');
  if (!code || !verifier || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return null;
  const codeHash = hash(code).digest('hex');
  const result = db.query(`UPDATE oauth_auth_codes SET used_at = CURRENT_TIMESTAMP
    WHERE code_hash = ? AND used_at IS NULL AND expires_at > CURRENT_TIMESTAMP`).run(codeHash);
  if (result.changes !== 1) return null;
  const row = db.query('SELECT * FROM oauth_auth_codes WHERE code_hash = ?').get(codeHash);
  if (!row || row.client_id !== params.get('client_id') || row.redirect_uri !== params.get('redirect_uri')
      || hash(verifier).digest('base64url') !== row.code_challenge) return null;
  const { privateKey, kid } = await getOrCreateFederationSigningKey();
  const user = localIdentity(row.user_id);
  if (!user) return null;
  const now = Math.floor(Date.now() / 1000);
  const token = await new SignJWT({
    preferred_username: user.handle, name: user.name, nonce: row.nonce ?? undefined
  }).setProtectedHeader({ alg: 'ES256', kid }).setIssuer(issuer).setSubject(user.id)
    .setAudience(row.client_id).setIssuedAt(now).setExpirationTime(now + 300).sign(privateKey);
  return { token_type: 'Bearer', expires_in: 300, id_token: token };
}
