import { describe, expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { BOARD_OPERATION_PROTOCOL_HEADER, BOARD_OPERATION_PROTOCOL_VERSION } from '../../shared/config/boardProtocol';
import * as apiRoutes from '../../shared/api/routes';
import { createRouter, requireProtocolVersion } from './router';

function backendRouteSources() {
  const routeDir = join(import.meta.dir, '..', 'routes');
  return [
    ...readdirSync(routeDir).filter(name => name.endsWith('.routes.ts')).map(name => readFileSync(join(routeDir, name), 'utf8')),
    readFileSync(join(import.meta.dir, '..', 'server.ts'), 'utf8')
  ];
}

function apiPathSamples() {
  return Object.entries(apiRoutes).map(([name, builder]) => {
    if (typeof builder === 'string') return builder;
    const parameters: any[] = Array.from({ length: builder.length }, () => 'route-test');
    if (builder.toString().startsWith('(shared: boolean')) parameters[0] = true;
    if (name === 'authModePath') parameters[0] = 'register';
    if (name === 'boardAccessEntryPath') parameters[1] = 'members';
    return String((builder as (...args: any[]) => string)(...parameters)).split('?')[0];
  });
}

function handlerPatterns(sources: string[]) {
  const patterns: RegExp[] = [];
  const exactPaths = new Set<string>();
  for (const source of sources) {
    for (const match of source.matchAll(/url\.pathname\.match\((\/\^.*?\/[gimsuy]*)\)/gs)) {
      try { patterns.push(Function(`return ${match[1]}`)()); } catch { /* Ignore non-literal patterns. */ }
    }
    for (const match of source.matchAll(/url\.pathname\s*===\s*(['"])(\/api\/[^'"]+)\1/g)) exactPaths.add(match[2]);
  }
  return (path: string) => exactPaths.has(path) || patterns.some(pattern => pattern.test(path) || pattern.test(`${path}/route-test`));
}

describe('router', () => {
  test('distinguishes unknown paths from unsupported methods', async () => {
    const router = createRouter();
    router.register('GET', /^\/api\/example$/, () => new Response('ok'));
    expect((await router.handle(new Request('http://localhost/api/example'))).status).toBe(200);
    expect((await router.handle(new Request('http://localhost/api/example', { method: 'POST' }))).status).toBe(405);
    expect((await router.handle(new Request('http://localhost/api/missing'))).status).toBe(404);
  });

  test('rejects an unsupported protocol version', () => {
    expect(requireProtocolVersion(new Request('http://localhost'))?.status).toBe(426);
    expect(requireProtocolVersion(new Request('http://localhost', {
      headers: { [BOARD_OPERATION_PROTOCOL_HEADER]: String(BOARD_OPERATION_PROTOCOL_VERSION) }
    }))).toBeUndefined();
  });

  test('every shared API path has a backend route handler', () => {
    const matchesHandler = handlerPatterns(backendRouteSources());
    const missing = [...new Set(apiPathSamples())].filter(path => !matchesHandler(path));
    expect(missing).toEqual([]);
  });
});
