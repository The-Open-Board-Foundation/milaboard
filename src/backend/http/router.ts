import { BOARD_OPERATION_PROTOCOL_HEADER, BOARD_OPERATION_PROTOCOL_MISMATCH, BOARD_OPERATION_PROTOCOL_VERSION } from '../../shared/config/boardProtocol';
import { json } from './responses';

export function requireProtocolVersion(request: Request, headers: Record<string, string> = {}): Response | undefined {
  if (request.headers.get(BOARD_OPERATION_PROTOCOL_HEADER) === String(BOARD_OPERATION_PROTOCOL_VERSION)) return;
  return json({
    code: BOARD_OPERATION_PROTOCOL_MISMATCH,
    error: 'This app version cannot save to this server. Reload the app. Your unsaved work is kept for recovery.',
    boardOperationProtocol: BOARD_OPERATION_PROTOCOL_VERSION
  }, 426, headers);
}

export type RouteHandler = (request: Request, match: RegExpMatchArray) => Response | Promise<Response>;

export function createRouter() {
  const routes: { path: RegExp; method: string; handler: RouteHandler }[] = [];
  return {
    register(method: string, path: RegExp, handler: RouteHandler) {
      routes.push({ method, path, handler });
    },
    async handle(request: Request): Promise<Response> {
      const pathname = new URL(request.url).pathname;
      let found = false;
      for (const route of routes) {
        const match = pathname.match(route.path);
        if (!match) continue;
        found = true;
        if (request.method === route.method) return route.handler(request, match);
      }
      return found ? json({ error: 'Method not allowed' }, 405) : json({ error: 'Not found.' }, 404);
    }
  };
}

export function requireAuth<T>(user: T | null | undefined): T | Response {
  return user ?? json({ error: 'Unauthorized' }, 401);
}

export function mapError(error: any): Response {
  if (error?.status) return json({ error: error.message, details: error.details }, error.status);
  throw error;
}
