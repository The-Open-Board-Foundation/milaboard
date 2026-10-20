import { join } from 'node:path';
import { parseFileLimit } from './files/file-config.js';

const maxFileBytes = parseFileLimit(Bun.env.MAX_FILE_BYTES, 25 * 1024 * 1024, 'MAX_FILE_BYTES', 1, 100 * 1024 * 1024);
const fileQuotaBytes = parseFileLimit(Bun.env.FILE_QUOTA_BYTES, 1024 * 1024 * 1024, 'FILE_QUOTA_BYTES', 1, 100 * 1024 * 1024 * 1024);
if (fileQuotaBytes < maxFileBytes) throw new Error('FILE_QUOTA_BYTES must be at least MAX_FILE_BYTES.');
import { DEFAULT_BACKEND_PORT, DEFAULT_FRONTEND_PORT, parsePort } from '../shared/config/ports.js';
import { MAX_BOARD_REQUEST_BYTES } from '../shared/domain/limits.js';

export const config = Object.freeze({
  port: parsePort(Bun.env.PORT, DEFAULT_BACKEND_PORT, 'PORT'),
  frontendPort: parsePort(Bun.env.MILABOARD_FRONTEND_PORT, DEFAULT_FRONTEND_PORT, 'MILABOARD_FRONTEND_PORT'),
  host: Bun.env.MILABOARD_HOST || '127.0.0.1',
  isProduction: Bun.env.NODE_ENV === 'production',
  allowRegistration: Bun.env.MILABOARD_ALLOW_REGISTRATION === 'true',
  publicOrigin: Bun.env.MILABOARD_PUBLIC_ORIGIN || '',
  publicRoot: join(import.meta.dir, '../../dist'),
  databasePath: Bun.env.MILABOARD_DATABASE_PATH || join(import.meta.dir, '../../milaboard.sqlite'),
  fileStoragePath: Bun.env.MILABOARD_FILE_STORAGE_PATH || '',
  maxFileBytes,
  fileQuotaBytes,
  maxBoardRequestBytes: MAX_BOARD_REQUEST_BYTES,
  maxRequestBytes: 64 * 1024
});
