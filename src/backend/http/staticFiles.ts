import { existsSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, join, normalize, relative, sep } from 'node:path';
import { config } from '../config';

const resolvePublicFile = (filePath: any) => {
  if (!existsSync(filePath)) return null;
  if (!statSync(filePath).isFile()) return null;
  const publicRoot = realpathSync(config.publicRoot);
  const resolvedPath = realpathSync(filePath);
  const resolvedRelative = relative(publicRoot, resolvedPath);
  if (resolvedRelative.startsWith('..') || isAbsolute(resolvedRelative)) return null;
  const pathParts = resolvedRelative.split(sep);
  const basename = pathParts.at(-1) || '';
  if (pathParts.some((part) => part.startsWith('.')) || /(?:\.sqlite(?:[-.]|$)|\.sqlite-wal$|\.sqlite-shm$|\.db(?:[-.]|$)|\.db-wal$|\.db-shm$|\.sqlite3(?:[-.]|$)|\.map$|\.pem$|\.crt$|\.key$|\.bak$|\.backup$)/i.test(basename)) return null;
  return resolvedPath;
};

const isReservedPath = (pathname: any) => {
  const pathParts = pathname.split('/').filter(Boolean);
  const basename = pathParts.at(-1) || '';
  return pathParts.some((part: any) => /^(?:src|@vite|@fs|node_modules)$/i.test(part))
    || pathParts.some((part: any) => part.startsWith('.'))
    || /^(?:vite\.config|config|server|connection|validation)(?:\.[^/]*)?$/i.test(basename)
    || /(?:\.sqlite(?:[-.]|$)|\.sqlite-wal$|\.sqlite-shm$|\.db(?:[-.]|$)|\.db-wal$|\.db-shm$|\.sqlite3(?:[-.]|$)|\.map$|\.pem$|\.crt$|\.key$|\.bak$|\.backup$)/i.test(basename);
};

export const serveStatic = async (pathname: any, { sensitive = false }: any = {}) => {
  const requestedPath = pathname === '/' ? '/index.html' : pathname;
  const headers = staticResponseHeaders(sensitive);
  const errorHeaders = { ...headers, 'Cache-Control': 'no-store' };
  let decodedPathname;
  try {
    decodedPathname = decodeURIComponent(requestedPath);
  } catch {
    return new Response('Not found', { status: 404, headers: errorHeaders });
  }
  if (decodedPathname.split('/').includes('..')) return new Response('Forbidden', { status: 403, headers: errorHeaders });
  if (isReservedPath(decodedPathname)) return new Response('Not found', { status: 404, headers: errorHeaders });
  const filePath = normalize(join(config.publicRoot, decodedPathname));
  const relativePath = relative(config.publicRoot, filePath);
  if (sensitive) headers['Cache-Control'] = 'no-store';
  else if (/^\/(?:assets|fonts)\//.test(decodedPathname)) headers['Cache-Control'] = 'public, max-age=31536000, immutable';
  else if (decodedPathname.endsWith('.html')) headers['Cache-Control'] = 'no-store';
  if (relativePath.startsWith('..') || isAbsolute(relativePath)) return new Response('Forbidden', { status: 403, headers: errorHeaders });
  const resolvedPath = resolvePublicFile(filePath);
  if (resolvedPath) {
    const responseHeaders = decodedPathname.endsWith('.html') ? { ...headers, 'Cache-Control': 'no-store' } : headers;
    return new Response(Bun.file(resolvedPath), { headers: responseHeaders });
  }
  return serveAppShell(filePath, decodedPathname, headers, errorHeaders);

};

function serveAppShell(filePath: string, decodedPathname: string, headers: HeadersInit, errorHeaders: HeadersInit) {
  if ((decodedPathname.split('/').at(-1) || '').includes('.')) return new Response('Not found', { status: 404, headers: errorHeaders });
  if (existsSync(filePath)) return new Response('Not found', { status: 404, headers: errorHeaders });
  const appShell = join(config.publicRoot, 'index.html');
  const resolvedShell = resolvePublicFile(appShell);
  if (resolvedShell) return new Response(Bun.file(resolvedShell), {
    headers: { ...headers, 'Cache-Control': 'no-store' }
  });
  return new Response('Frontend build not found. Run `bun run build` first.', { status: 404, headers: errorHeaders });
}

function staticResponseHeaders(sensitive: boolean) {
  const headers: Record<string, any> = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': sensitive ? 'no-referrer' : 'strict-origin-when-cross-origin',
    'Content-Security-Policy': "default-src 'self'; base-uri 'self'; object-src 'none'; form-action 'self'; img-src 'self' https: data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self'; script-src 'self'; connect-src 'self'; frame-src https://www.youtube.com https://player.vimeo.com; frame-ancestors 'none'"
  };
  if (sensitive) headers['Cache-Control'] = 'no-store';
  if (config.isProduction) headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  return headers;
}
