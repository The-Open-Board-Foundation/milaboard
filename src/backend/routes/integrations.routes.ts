import { GIT_OWNER_PATTERN, GIT_REPO_PATTERN } from '../../shared/domain/gitCard';
import { getCurrentSessionUser, getSessionHash, getSessionUser } from '../auth/session.service';
import { createRateLimiter } from '../http/rateLimit';
import { readJson } from '../http/request';
import { json, jsonWithCookie } from '../http/responses';
import { IntegrationError } from '../integrations/github-http';
import {
  connectGitHubToken, disconnectIntegration, finishGitHubOAuth, listUserIntegrations,
  createGitHubCommentForUser, refreshGitBatchForUser, resolveGitUrlForUser, startGitHubOAuth, listGitHubReposForUser, listGitHubItemsForUser,
  createGitHubIssueForUser, updateGitHubIssueStateForUser, listGitHubCodeForUser, getGitHubBoardRepo, setGitHubBoardRepo
} from '../integrations/integration.service';
import { releaseLinkPreviewRequest, reserveLinkPreviewRequest } from '../link-previews/link-preview.service';
import { validateBoardId } from '../validation';

const githubReadLimiter = createRateLimiter(60_000, 120, 10_000);
const githubWriteLimiter = createRateLimiter(60_000, 30, 10_000);
const githubRateLimitResponse = () => json({ error: 'Too many GitHub requests. Try again later.' }, 429);

type IntegrationAction = 'list' | 'disconnect' | 'callback' | 'start' | 'connectToken' | 'refreshBatch' | 'createComment' | 'resolve' | 'repos' | 'items' | 'branches' | 'commits' | 'boardRepo' | 'createIssue' | 'updateIssue';
type IntegrationRoute = { action: IntegrationAction; methods: string[] };

function integrationReadRoute(url: URL): IntegrationRoute | undefined {
  if (url.pathname === '/api/integrations') return { action: 'list', methods: ['GET'] };
  if (url.pathname === '/api/integrations/github/callback') return { action: 'callback', methods: ['GET'] };
  if (url.pathname === '/api/integrations/github/repos') return { action: 'repos', methods: ['GET'] };
  if (url.pathname === '/api/integrations/github/items') return { action: 'items', methods: ['GET'] };
  if (url.pathname === '/api/integrations/github/branches') return { action: 'branches', methods: ['GET'] };
  if (url.pathname === '/api/integrations/github/commits') return { action: 'commits', methods: ['GET'] };
  if (url.pathname === '/api/integrations/github/board-repo') return { action: 'boardRepo', methods: ['GET', 'PUT'] };
}

function integrationWriteRoute(url: URL): IntegrationRoute | undefined {
  if (url.pathname === '/api/integrations/github') return { action: 'disconnect', methods: ['DELETE'] };
  if (url.pathname === '/api/integrations/github/oauth/start') return { action: 'start', methods: ['POST'] };
  if (url.pathname === '/api/integrations/github/token') return { action: 'connectToken', methods: ['POST'] };
  if (url.pathname === '/api/integrations/git/refresh-batch') return { action: 'refreshBatch', methods: ['POST'] };
  if (url.pathname === '/api/integrations/github/comments') return { action: 'createComment', methods: ['POST'] };
  if (url.pathname === '/api/integrations/git/resolve') return { action: 'resolve', methods: ['POST'] };
  if (url.pathname === '/api/integrations/github/issues') return { action: 'createIssue', methods: ['POST'] };
  if (url.pathname === '/api/integrations/github/issues/state') return { action: 'updateIssue', methods: ['PATCH'] };
}

const githubResourceActions = new Set<IntegrationAction>([
  'repos', 'items', 'branches', 'commits', 'createIssue', 'updateIssue', 'createComment'
]);

export async function handleIntegrationsRoutes(request: Request, url: URL, isRateLimited: (key: string) => boolean) {
  const route = integrationReadRoute(url) ?? integrationWriteRoute(url);
  if (!route) return;
  const { action, methods } = route;
  if (!methods.includes(request.method)) return json({ error: 'Method not allowed.' }, 405, { Allow: methods.join(', ') });
  if (action === 'callback') return finishGitHubOAuth(request, url);

  const user = getSessionUser(request);
  if (!user) return json({ error: 'Unauthorized' }, 401);
  const userId = user.user_id;
  if (action === 'list') return json({ integrations: listUserIntegrations(userId) });
  if (action === 'disconnect') {
    if (!getCurrentSessionUser(request, userId)) return json({ error: 'Unauthorized' }, 401);
    return json({ integrations: disconnectIntegration(userId, 'github') });
  }
  if (action === 'boardRepo') {
    const limiter = request.method === 'GET' ? githubReadLimiter : githubWriteLimiter;
    if (limiter.isLimited(userId)) return githubRateLimitResponse();
    return handleBoardRepo(request, url, userId);
  }
  if (githubResourceActions.has(action)) {
    return handleGitHubResources(request, url, userId, action);
  }
  return handleGitHubConnection(request, userId, action, isRateLimited);
}

async function handleGitHubConnection(
  request: Request, userId: string, action: IntegrationAction, isRateLimited: (key: string) => boolean
) {
  const refreshBatch = action === 'refreshBatch';
  const parsed = await readJson(request, refreshBatch ? 64 * 1024 : 8 * 1024);
  if (parsed.error) return json({ error: parsed.error }, parsed.status);
  if (!getCurrentSessionUser(request, userId)) return json({ error: 'Unauthorized' }, 401);
  try {
    if (refreshBatch || action === 'resolve') {
      return await handleGitResolution(request, userId, parsed.body, refreshBatch);
    }

    if (isRateLimited(`github-integration:${userId}`)) {
      return json({ error: 'Too many connection attempts. Try again later.' }, 429);
    }
    const sessionHash = getSessionHash(request);
    if (action === 'start') {
      const { authorizationUrl, cookie } = startGitHubOAuth(userId, sessionHash, parsed.body?.returnTo);
      return jsonWithCookie({ authorizationUrl }, cookie);
    }
    const integrations = await connectGitHubToken(userId, parsed.body?.token, sessionHash);
    return json({ integrations });
  } catch (error) {
    if (error instanceof IntegrationError) return json({ error: error.message }, error.status);
    throw error;
  }
}

async function handleGitHubResources(
  request: Request,
  url: URL,
  userId: string,
  action: IntegrationAction
) {
  const reading = ['repos', 'items', 'branches', 'commits'].includes(action);
  if ((reading ? githubReadLimiter : githubWriteLimiter).isLimited(userId)) return githubRateLimitResponse();

  try {
    const query = url.searchParams.get('query')?.trim() ?? '';
    if (reading && query.length > 256) return json({ error: 'Search is limited to 256 characters.' }, 400);
    if (action === 'repos') {
      const result = await listGitHubReposForUser(userId, query);
      return getCurrentSessionUser(request, userId) ? json(result) : json({ error: 'Unauthorized' }, 401);
    }

    const resource = await parseGitHubResourceRequest(request, url, userId, reading);
    if ('error' in resource) return resource.error;

    if (reading) return await readGitHubResource(request, url, userId, action, resource, query);
    return await writeGitHubResource(userId, action, resource);
  } catch (error) {
    if (error instanceof IntegrationError) return json({ error: error.message }, error.status);
    throw error;
  }
}

async function parseGitHubResourceRequest(request: Request, url: URL, userId: string, reading: boolean) {
  const parsed = reading ? null : await readJson(request, 16 * 1024);
  if (parsed?.error) return { error: json({ error: parsed.error }, parsed.status) } as const;
  if (!getCurrentSessionUser(request, userId)) return { error: json({ error: 'Unauthorized' }, 401) } as const;
  const body = parsed?.body;
  const owner = reading ? url.searchParams.get('owner') : body?.owner;
  const repo = reading ? url.searchParams.get('repo') : body?.repo;
  if (typeof owner !== 'string' || typeof repo !== 'string'
    || !GIT_OWNER_PATTERN.test(owner) || !GIT_REPO_PATTERN.test(repo)) {
    return { error: json({ error: 'Enter a valid GitHub repository as owner/repo.' }, 400) } as const;
  }

  return { owner, repo, body };
}

type GitHubResourceInput = { owner: string; repo: string; body: any };

async function readGitHubResource(
  request: Request, url: URL, userId: string, action: IntegrationAction, { owner, repo }: GitHubResourceInput, query: string
) {
  if (action === 'branches' || action === 'commits') {
    const result = await listGitHubCodeForUser(userId, owner, repo, action, query);
    return getCurrentSessionUser(request, userId) ? json({ items: result }) : json({ error: 'Unauthorized' }, 401);
  }

  const state = url.searchParams.get('state') ?? 'open';
  const kind = url.searchParams.get('kind') ?? 'all';
  if ((state !== 'open' && state !== 'closed' && state !== 'all')
    || (kind !== 'all' && kind !== 'issue' && kind !== 'pull_request')) {
    return json({ error: 'Enter a valid GitHub item type and state.' }, 400);
  }
  const result = await listGitHubItemsForUser(userId, owner, repo, { state, kind, query });
  return getCurrentSessionUser(request, userId) ? json({ items: result }) : json({ error: 'Unauthorized' }, 401);

}

async function writeGitHubResource(
  userId: string, action: IntegrationAction, { owner, repo, body }: GitHubResourceInput
) {
  if (action === 'createIssue') return createGitHubIssueRoute(userId, owner, repo, body);
  if (action === 'createComment') {
    const { number, body: comment } = body ?? {};
    if (!Number.isSafeInteger(number) || number < 1 || typeof comment !== 'string' || !comment.trim() || comment.length > 2048) {
      return json({ error: 'Enter a valid issue number and a comment of 1 to 2048 characters.' }, 400);
    }
    const commentUrl = await createGitHubCommentForUser(userId, owner, repo, number, comment);
    return json({ ok: true, commentUrl }, 201);
  }

  const { number, state } = body ?? {};
  if (typeof number !== 'number' || !Number.isSafeInteger(number) || number < 1
    || (state !== 'open' && state !== 'closed')) {
    return json({ error: 'Enter a valid issue number and state.' }, 400);
  }
  return json(await updateGitHubIssueStateForUser(userId, owner, repo, number, state));
}

async function handleBoardRepo(request: Request, url: URL, userId: string) {
  try {
    const reading = request.method === 'GET';
    const parsed = reading ? null : await readJson(request, 8 * 1024);
    if (parsed?.error) return json({ error: parsed.error }, parsed.status);
    if (!getCurrentSessionUser(request, userId)) return json({ error: 'Unauthorized' }, 401);
    const boardId = reading ? url.searchParams.get('boardId') : parsed?.body?.boardId;
    const boardIdError = validateBoardId(boardId);
    if (boardIdError) return json({ error: boardIdError }, 400);
    if (reading) return json({ repo: getGitHubBoardRepo(userId, boardId) });
    const { owner, repo } = parsed?.body ?? {};
    if (typeof owner !== 'string' || typeof repo !== 'string'
      || ((owner !== '' || repo !== '') && (!GIT_OWNER_PATTERN.test(owner) || !GIT_REPO_PATTERN.test(repo)))) {
      return json({ error: 'Enter a valid GitHub repository as owner/repo.' }, 400);
    }
    return json({ repo: setGitHubBoardRepo(userId, boardId, owner, repo) });
  } catch (error) {
    if (error instanceof IntegrationError) return json({ error: error.message }, error.status);
    throw error;
  }
}

async function createGitHubIssueRoute(userId: string, owner: string, repo: string, body: any) {
  const { title, body: description } = body ?? {};
  if (typeof title !== 'string' || !title.trim() || title.length > 256
    || (description !== undefined && (typeof description !== 'string' || description.length > 2048))) {
    return json({ error: 'Enter a title of 1 to 256 characters and a description of at most 2048 characters.' }, 400);
  }
  return json(await createGitHubIssueForUser(userId, owner, repo, title.trim(), description), 201);
}

async function handleGitResolution(request: Request, userId: string, body: any, refreshBatch: boolean) {
  if (refreshBatch) {
    if (githubWriteLimiter.isLimited(userId)) {
      return json({ error: 'Too many GitHub refresh requests. Try again later.' }, 429);
    }
    const result = await refreshGitBatchForUser(userId, body?.urls);
    return getCurrentSessionUser(request, userId) ? json(result) : json({ error: 'Unauthorized' }, 401);
  }
  if (typeof body?.url !== 'string' || body.url.length > 4096) {
    return json({ error: 'A link URL is required.' }, 400);
  }
  if (!reserveLinkPreviewRequest(userId)) return json({ error: 'Too many link previews. Try again shortly.' }, 429);
  try {
    const preview = await resolveGitUrlForUser(userId, body.url);
    if (!getCurrentSessionUser(request, userId)) return json({ error: 'Unauthorized' }, 401);
    return json(preview);
  } finally {
    releaseLinkPreviewRequest(userId);
  }
}
