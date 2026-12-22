import { dirname, isAbsolute, join, resolve } from 'node:path';
import { parseFileLimit } from './files/file-config';
import { parseStockImageProvider } from './stock-images/provider';

const maxFileBytes = parseFileLimit(Bun.env.MAX_FILE_BYTES, 25 * 1024 * 1024, 'MAX_FILE_BYTES', 1, 100 * 1024 * 1024);
const fileQuotaBytes = parseFileLimit(Bun.env.FILE_QUOTA_BYTES, 1024 * 1024 * 1024, 'FILE_QUOTA_BYTES', 1, 100 * 1024 * 1024 * 1024);
if (fileQuotaBytes < maxFileBytes) throw new Error('FILE_QUOTA_BYTES must be at least MAX_FILE_BYTES.');
const passwordResetSmtpPort = Number.parseInt(Bun.env.MILABOARD_SMTP_PORT || '465', 10);
const passwordResetSmtpTls = (Bun.env.MILABOARD_SMTP_TLS || 'implicit').toLowerCase();
if (!Number.isInteger(passwordResetSmtpPort) || passwordResetSmtpPort < 1 || passwordResetSmtpPort > 65535) {
  throw new Error('MILABOARD_SMTP_PORT must be a valid TCP port.');
}
if (!['implicit', 'starttls'].includes(passwordResetSmtpTls)) {
  throw new Error('MILABOARD_SMTP_TLS must be implicit or starttls.');
}
const passwordResetSmtpUser = Bun.env.MILABOARD_SMTP_USER || '';
const passwordResetSmtpPassword = Bun.env.MILABOARD_SMTP_PASSWORD || '';
if (Boolean(passwordResetSmtpUser) !== Boolean(passwordResetSmtpPassword)) {
  throw new Error('MILABOARD_SMTP_USER and MILABOARD_SMTP_PASSWORD must be set together.');
}
const googleClientId = Bun.env.MILABOARD_GOOGLE_CLIENT_ID || '';
const googleClientSecret = Bun.env.MILABOARD_GOOGLE_CLIENT_SECRET || '';
const googleRedirectUri = Bun.env.MILABOARD_GOOGLE_REDIRECT_URI || '';
if (Boolean(googleClientId) !== Boolean(googleClientSecret)) {
  throw new Error('MILABOARD_GOOGLE_CLIENT_ID and MILABOARD_GOOGLE_CLIENT_SECRET must be set together.');
}
if (googleClientId && !googleRedirectUri) {
  throw new Error('MILABOARD_GOOGLE_REDIRECT_URI is required when Google sign-in is enabled.');
}
if (googleRedirectUri) {
  let redirect;
  try { redirect = new URL(googleRedirectUri); } catch { throw new Error('MILABOARD_GOOGLE_REDIRECT_URI must be an absolute URL.'); }
  const localHttp = !['localhost', '127.0.0.1', '[::1]'].includes(redirect.hostname);
  if (!['http:', 'https:'].includes(redirect.protocol) || (redirect.protocol !== 'https:' && (Bun.env.NODE_ENV === 'production' || localHttp))
      || redirect.username || redirect.password || redirect.search || redirect.hash || redirect.pathname !== '/api/auth/google/callback') {
    throw new Error('MILABOARD_GOOGLE_REDIRECT_URI must use HTTPS and the /api/auth/google/callback path.');
  }
  if (Bun.env.NODE_ENV === 'production' && Bun.env.MILABOARD_PUBLIC_ORIGIN && redirect.origin !== new URL(Bun.env.MILABOARD_PUBLIC_ORIGIN).origin) {
    throw new Error('MILABOARD_GOOGLE_REDIRECT_URI must use MILABOARD_PUBLIC_ORIGIN.');
  }
}
const integrationSecret = Bun.env.MILABOARD_INTEGRATION_SECRET || '';
if (Bun.env.MILABOARD_INTEGRATION_SECRET !== undefined && integrationSecret.length < 16) {
  throw new Error('MILABOARD_INTEGRATION_SECRET must have at least 16 characters.');
}
const githubWebhookSecret = Bun.env.MILABOARD_GITHUB_WEBHOOK_SECRET || '';
if (githubWebhookSecret && githubWebhookSecret.length < 16) {
  throw new Error('MILABOARD_GITHUB_WEBHOOK_SECRET must be at least 16 characters.');
}
const githubClientId = Bun.env.MILABOARD_GITHUB_CLIENT_ID || '';
const githubClientSecret = Bun.env.MILABOARD_GITHUB_CLIENT_SECRET || '';
const githubRedirectUri = Bun.env.MILABOARD_GITHUB_REDIRECT_URI || '';
const githubConfigValues = [githubClientId, githubClientSecret, githubRedirectUri];
if (githubConfigValues.some(Boolean) && !githubConfigValues.every(Boolean)) {
  throw new Error('All MILABOARD_GITHUB_* OAuth settings must be set together.');
}
if (githubRedirectUri) {
  let redirect;
  try { redirect = new URL(githubRedirectUri); } catch { throw new Error('MILABOARD_GITHUB_REDIRECT_URI must be an absolute URL.'); }
  const localHttp = !['localhost', '127.0.0.1', '[::1]'].includes(redirect.hostname);
  if (!['http:', 'https:'].includes(redirect.protocol) || (redirect.protocol !== 'https:' && (Bun.env.NODE_ENV === 'production' || localHttp))
      || redirect.username || redirect.password || redirect.search || redirect.hash || redirect.pathname !== '/api/integrations/github/callback') {
    throw new Error('MILABOARD_GITHUB_REDIRECT_URI must use HTTPS and the /api/integrations/github/callback path.');
  }
  if (Bun.env.NODE_ENV === 'production' && Bun.env.MILABOARD_PUBLIC_ORIGIN && redirect.origin !== new URL(Bun.env.MILABOARD_PUBLIC_ORIGIN).origin) {
    throw new Error('MILABOARD_GITHUB_REDIRECT_URI must use MILABOARD_PUBLIC_ORIGIN.');
  }
}
const appleClientId = Bun.env.MILABOARD_APPLE_CLIENT_ID || '';
const appleTeamId = Bun.env.MILABOARD_APPLE_TEAM_ID || '';
const appleKeyId = Bun.env.MILABOARD_APPLE_KEY_ID || '';
const applePrivateKeyPath = Bun.env.MILABOARD_APPLE_PRIVATE_KEY_PATH || '';
const appleRedirectUri = Bun.env.MILABOARD_APPLE_REDIRECT_URI || '';
const appleConfigValues = [appleClientId, appleTeamId, appleKeyId, applePrivateKeyPath, appleRedirectUri];
if (appleConfigValues.some(Boolean) && !appleConfigValues.every(Boolean)) {
  throw new Error('All MILABOARD_APPLE_* sign-in settings must be set together.');
}
if (applePrivateKeyPath && !isAbsolute(applePrivateKeyPath)) {
  throw new Error('MILABOARD_APPLE_PRIVATE_KEY_PATH must be an absolute path.');
}
if (appleRedirectUri) {
  let redirect;
  try { redirect = new URL(appleRedirectUri); } catch { throw new Error('MILABOARD_APPLE_REDIRECT_URI must be an absolute HTTPS URL.'); }
  if (redirect.protocol !== 'https:' || redirect.username || redirect.password || redirect.search || redirect.hash
      || redirect.pathname !== '/api/auth/apple/callback' || ['localhost', '127.0.0.1', '[::1]'].includes(redirect.hostname)) {
    throw new Error('MILABOARD_APPLE_REDIRECT_URI must be a public HTTPS URL with the /api/auth/apple/callback path.');
  }
  if (Bun.env.MILABOARD_PUBLIC_ORIGIN && redirect.origin !== new URL(Bun.env.MILABOARD_PUBLIC_ORIGIN).origin) {
    throw new Error('MILABOARD_APPLE_REDIRECT_URI must use MILABOARD_PUBLIC_ORIGIN.');
  }
}
import { DEFAULT_ADMIN_PORT, DEFAULT_BACKEND_PORT, DEFAULT_FRONTEND_PORT, parsePort } from '../shared/config/ports';
import { MAX_BOARD_REQUEST_BYTES } from '../shared/domain/limits';

const databasePath = Bun.env.MILABOARD_DATABASE_PATH || join(import.meta.dir, '../../milaboard.sqlite');

export const config = Object.freeze({
  port: parsePort(Bun.env.PORT, DEFAULT_BACKEND_PORT, 'PORT'),
  frontendPort: parsePort(Bun.env.MILABOARD_FRONTEND_PORT, DEFAULT_FRONTEND_PORT, 'MILABOARD_FRONTEND_PORT'),
  host: Bun.env.MILABOARD_HOST || '127.0.0.1',
  adminPort: parsePort(Bun.env.MILABOARD_ADMIN_PORT, DEFAULT_ADMIN_PORT, 'MILABOARD_ADMIN_PORT'),
  adminHost: Bun.env.MILABOARD_ADMIN_HOST || '127.0.0.1',
  adminPassword: Bun.env.MILABOARD_ADMIN_PASSWORD || '',
  isProduction: Bun.env.NODE_ENV === 'production',
  allowRegistration: Bun.env.MILABOARD_ALLOW_REGISTRATION === 'true',
  publicOrigin: Bun.env.MILABOARD_PUBLIC_ORIGIN || '',
  integrationSecret,
  githubWebhookSecret,
  githubClientId,
  githubClientSecret,
  githubRedirectUri,
  googleClientId,
  googleClientSecret,
  googleRedirectUri,
  appleClientId,
  appleTeamId,
  appleKeyId,
  applePrivateKeyPath,
  appleRedirectUri,
  passwordResetSmtpHost: Bun.env.MILABOARD_SMTP_HOST || '',
  passwordResetSmtpPort,
  passwordResetSmtpTls,
  passwordResetSmtpUser,
  passwordResetSmtpPassword,
  passwordResetSmtpTlsCa: Bun.env.MILABOARD_SMTP_TLS_CA || '',
  passwordResetFrom: Bun.env.MILABOARD_SMTP_FROM || '',
  publicRoot: join(import.meta.dir, '../../dist'),
  databasePath,
  backupDir: resolve(Bun.env.MILABOARD_BACKUP_DIR || join(dirname(resolve(databasePath)), 'backups')),
  fileStoragePath: Bun.env.MILABOARD_FILE_STORAGE_PATH || '',
  pexelsApiKey: (Bun.env.MILABOARD_PEXELS_API_KEY || '').trim(),
  stockImageProvider: parseStockImageProvider(Bun.env.MILABOARD_STOCK_IMAGE_PROVIDER)
    || ((Bun.env.MILABOARD_PEXELS_API_KEY || '').trim() ? 'pexels' : ''),
  stockImageApiKey: (Bun.env.MILABOARD_STOCK_IMAGE_API_KEY || Bun.env.MILABOARD_PEXELS_API_KEY || '').trim(),
  maxFileBytes,
  fileQuotaBytes,
  maxBoardRequestBytes: MAX_BOARD_REQUEST_BYTES,
  maxRequestBytes: 64 * 1024
});
