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

const compressibleAsset = /^\/assets\/.*\.(?:js|mjs|css)$/;
const assetSidecar = /\.(?:js|mjs|css)\.(?:br|gz)$/;
const encodedVariants = [
  { coding: 'br', extension: '.br' },
  { coding: 'gzip', extension: '.gz' }
];

function encodingQualities(header: string | null) {
  const qualities = new Map<string, number>();
  for (const field of (header || '').split(',')) {
    const [coding, ...parameters] = field.toLowerCase().split(';').map(part => part.trim());
    if (!coding) continue;
    const weight = parameters.find(parameter => /^q\s*=/.test(parameter));
    const value = weight?.split('=')[1]?.trim();
    const quality = !weight ? 1 : /^(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/.test(value || '') ? Number(value) : 0;
    qualities.set(coding, quality);
  }
  return qualities;
}

function serveGeneratedAsset(resolvedPath: string, headers: Record<string, string>, acceptEncoding: string | null, hasRange: boolean) {
  headers.Vary = 'Accept-Encoding';
  const original = Bun.file(resolvedPath);
  if (!hasRange) {
    const qualities = encodingQualities(acceptEncoding);
    const wildcard = qualities.get('*');
    const identity = qualities.get('identity');
    const variants = encodedVariants
      .map(variant => ({ ...variant, quality: qualities.get(variant.coding) ?? wildcard ?? 0 }))
      .filter(variant => variant.quality > 0 && variant.quality >= (identity ?? 0))
      .sort((a, b) => b.quality - a.quality);
    for (const { coding, extension } of variants) {
      const sidecar = resolvePublicFile(resolvedPath + extension);
      if (sidecar) return new Response(Bun.file(sidecar), {
        headers: { ...headers, 'Content-Type': original.type, 'Content-Encoding': coding }
      });
    }
    if ((identity ?? (wildcard === 0 ? 0 : 1)) === 0) {
      return new Response(null, { status: 406, headers: { ...headers, 'Cache-Control': 'no-store' } });
    }
  }
  return new Response(original, { headers });
}

export const serveStatic = async (pathname: any, { sensitive = false, acceptEncoding = null, hasRange = false }: { sensitive?: boolean; acceptEncoding?: string | null; hasRange?: boolean } = {}) => {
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
  if (isReservedPath(decodedPathname) || (decodedPathname.startsWith('/assets/') && assetSidecar.test(decodedPathname))) return new Response('Not found', { status: 404, headers: errorHeaders });
  const filePath = normalize(join(config.publicRoot, decodedPathname));
  const relativePath = relative(config.publicRoot, filePath);
  if (sensitive) headers['Cache-Control'] = 'no-store';
  else if (/^\/(?:assets|fonts)\//.test(decodedPathname)) headers['Cache-Control'] = 'public, max-age=31536000, immutable';
  else if (decodedPathname.endsWith('.html')) headers['Cache-Control'] = 'no-store';
  if (relativePath.startsWith('..') || isAbsolute(relativePath)) return new Response('Forbidden', { status: 403, headers: errorHeaders });
  const resolvedPath = resolvePublicFile(filePath);
  if (resolvedPath) {
    if (compressibleAsset.test(decodedPathname)) return serveGeneratedAsset(resolvedPath, headers, acceptEncoding, hasRange);
    const responseHeaders = decodedPathname.endsWith('.html') ? { ...headers, 'Cache-Control': 'no-store' } : headers;
    return new Response(Bun.file(resolvedPath), { headers: responseHeaders });
  }
  return serveAppShell(filePath, decodedPathname, headers, errorHeaders);

};

export async function servePublicEmbedApp() {
  const response = await serveStatic('/', { sensitive: true });
  if (!response.ok) return response;
  const localAncestors = config.isProduction ? '' : ' http://localhost:* http://127.0.0.1:*';
  const policy = response.headers.get('Content-Security-Policy')!;
  response.headers.set('Content-Security-Policy', policy.replace("frame-ancestors 'none'", `frame-ancestors 'self' https:${localAncestors}`));
  response.headers.delete('X-Frame-Options');
  return response;
}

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
