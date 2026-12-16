import { createLogger, elapsedMs, formatError } from '../utils/logger';

const methods = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);
const routeSegments = new Set([
  'api', 'account', 'admin', 'apple', 'assets', 'assignees', 'auth', 'backups', 'board-templates',
  'boards', 'callback', 'client-info', 'clipper', 'clone-manifest', 'confirm', 'editor-link',
  'feedback-operations', 'file', 'files', 'github', 'google', 'health', 'identities', 'integrations',
  'invitations', 'invites', 'labels', 'link', 'link-preview', 'lock', 'login', 'logout', 'me',
  'members', 'notifications', 'operations', 'password', 'password-reset', 'pdf', 'preview',
  'public', 'public-link', 'publish-preview', 'quick-notes', 'register', 'report', 'reports', 'request', 'reset', 'resolve',
  'restore', 'search', 'sessions', 'settings', 'shared-boards', 'sign-out', 'smtp', 'start',
  'stock-images', 'subscribe', 'trash', 'unlock', 'usage', 'users', 'view', 'webhooks'
]);

// Only known route segments can appear in logs. Paths can contain credentials and filenames.
function safePathname(pathname: string) {
  if (pathname === '/') return '/';
  if (pathname.startsWith('/embed/')) return '/embed/:value';
  if (!pathname.startsWith('/api/')) return '/:page';
  const segments = pathname.split('/', 9);
  return segments.map((segment, index) => {
    if (index === 0) return '';
    if (index === 3 && segments[2] === 'public') return ':value';
    return routeSegments.has(segment) ? segment : ':value';
  }).join('/');
}

export function createRequestLogger(scope: string) {
  const log = createLogger(scope);
  return async <T extends Response | undefined>(request: Request, url: URL, handle: () => T | Promise<T>): Promise<T> => {
    const startedAt = performance.now();
    const fields = (status: number) => ({
      method: methods.has(request.method) ? request.method : 'OTHER',
      pathname: safePathname(url.pathname),
      status,
      durationMs: elapsedMs(startedAt)
    });
    try {
      const response = await handle();
      const status = response?.status ?? 101;
      if (status === 503 && response?.headers.has('Retry-After')) log.warn('HTTP request rejected during maintenance', fields(status));
      else if (status >= 500) log.error('HTTP request failed', fields(status));
      else if ([401, 403, 413, 421, 426, 429].includes(status)) log.warn('HTTP request rejected', fields(status));
      else log.debug('HTTP request completed', fields(status));
      return response;
    } catch (error) {
      log.error('HTTP request failed', { ...fields(500), ...formatError(error, 'Request handler threw an exception') });
      throw error;
    }
  };
}
