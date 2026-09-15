import { join } from 'node:path';

export const config = Object.freeze({
  port: Number(Bun.env.PORT || 4000),
  host: Bun.env.MILABOARD_HOST || '127.0.0.1',
  isProduction: Bun.env.NODE_ENV === 'production',
  allowRegistration: Bun.env.MILABOARD_ALLOW_REGISTRATION === 'true',
  publicOrigin: Bun.env.MILABOARD_PUBLIC_ORIGIN || '',
  publicRoot: join(import.meta.dir, '../../dist'),
  databasePath: Bun.env.MILABOARD_DATABASE_PATH || join(import.meta.dir, '../../milaboard.sqlite'),
  maxBoardRequestBytes: 10 * 1024 * 1024,
  maxRequestBytes: 64 * 1024
});
