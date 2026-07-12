import { join } from 'node:path';

export const config = Object.freeze({
  port: Number(Bun.env.PORT || 4000),
  isProduction: Bun.env.NODE_ENV === 'production',
  publicRoot: join(import.meta.dir, '../../dist'),
  databasePath: join(import.meta.dir, '../../milaboard.sqlite'),
  maxBoardRequestBytes: 10 * 1024 * 1024,
  maxRequestBytes: 64 * 1024
});
