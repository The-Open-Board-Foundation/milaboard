import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { adminStore } from '../admin/admin-instance';
import { config } from '../config';

export type EncryptedToken = { encrypted_access_token: string; token_iv: string; token_tag: string };

const AUTO_SECRET_KEY = 'integration_secret';

// MILABOARD_INTEGRATION_SECRET takes precedence. Without it, a random secret is
// created once and kept in admin.sqlite. An empty result means no storage is available.
export function getIntegrationSecret(): string {
  if (config.integrationSecret) return config.integrationSecret;
  try {
    const saved = adminStore.getSetting(AUTO_SECRET_KEY);
    if (saved) return saved;
    adminStore.setSetting(AUTO_SECRET_KEY, randomBytes(32).toString('hex'));
    return adminStore.getSetting(AUTO_SECRET_KEY) || '';
  } catch {
    return '';
  }
}

export const integrationSecretSource = (): 'env' | 'auto' => (config.integrationSecret ? 'env' : 'auto');

export const isTokenStorageConfigured = () => Boolean(getIntegrationSecret());

function encryptionKey() {
  const secret = getIntegrationSecret();
  if (!secret) throw new Error('Integration token storage is unavailable.');
  return createHash('sha256').update(secret).digest();
}

export function encryptToken(token: string): EncryptedToken {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  return {
    encrypted_access_token: Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]).toString('base64'),
    token_iv: iv.toString('base64'),
    token_tag: cipher.getAuthTag().toString('base64')
  };
}

export function decryptToken(token: EncryptedToken) {
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(token.token_iv, 'base64'), { authTagLength: 16 });
  decipher.setAuthTag(Buffer.from(token.token_tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(token.encrypted_access_token, 'base64')), decipher.final()]).toString('utf8');
}
