import { existsSync } from 'node:fs';
import { isAbsolute, join, normalize, relative } from 'node:path';
import { config } from '../config.js';

export const serveStatic = async (pathname) => {
  const requestedPath = pathname === '/' ? '/index.html' : pathname;
  const filePath = normalize(join(config.publicRoot, requestedPath));
  const relativePath = relative(config.publicRoot, filePath);
  if (relativePath.startsWith('..') || isAbsolute(relativePath)) return new Response('Forbidden', { status: 403 });
  if (existsSync(filePath)) return new Response(Bun.file(filePath));
  const appShell = join(config.publicRoot, 'index.html');
  if (existsSync(appShell)) return new Response(Bun.file(appShell));
  return new Response('Frontend build not found. Run `bun run build` first.', { status: 404 });
};
