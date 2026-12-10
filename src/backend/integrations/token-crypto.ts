import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { config } from '../config';

export type EncryptedToken = { encrypted_access_token: string; token_iv: string; token_tag: string };

function encryptionKey() {
  if (!config.integrationSecret) throw new Error('Integration token storage requires MILABOARD_INTEGRATION_SECRET.');
  return createHash('sha256').update(config.integrationSecret).digest();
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
