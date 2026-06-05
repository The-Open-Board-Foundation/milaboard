import { existsSync } from 'node:fs';
import { join, normalize } from 'node:path';

const port = Number(Bun.env.PORT || 4000);
const isProduction = Bun.env.NODE_ENV === 'production';
const publicRoot = join(import.meta.dir, '../../dist');

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });

const serveStatic = async (pathname) => {
  const requestedPath = pathname === '/' ? '/index.html' : pathname;
  const filePath = normalize(join(publicRoot, requestedPath));

  if (!filePath.startsWith(normalize(publicRoot))) {
    return new Response('Forbidden', { status: 403 });
  }

  if (existsSync(filePath)) {
    return new Response(Bun.file(filePath));
  }

  const appShell = join(publicRoot, 'index.html');
  if (existsSync(appShell)) {
    return new Response(Bun.file(appShell));
  }

  return new Response('Frontend build not found. Run `bun run build` first.', { status: 404 });
};

Bun.serve({
  port,
  async fetch(request) {
    const url = new URL(request.url);

    if (url.pathname === '/api/health') {
      return json({
        ok: true,
        app: 'milaboard',
        mode: isProduction ? 'production' : 'development'
      });
    }

    if (url.pathname === '/api/config') {
      return json({
        appName: 'Milaboard',
        selfHosted: true
      });
    }

    return serveStatic(url.pathname);
  }
});

console.log(`Milaboard server listening on http://localhost:${port}`);
