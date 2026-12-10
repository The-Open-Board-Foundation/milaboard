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

export async function handleIntegrationsRoutes(request: Request, url: URL, isRateLimited: (key: string) => boolean) {
  const list = url.pathname === '/api/integrations';
  const disconnect = url.pathname === '/api/integrations/github';
  const callback = url.pathname === '/api/integrations/github/callback';
  const start = url.pathname === '/api/integrations/github/oauth/start';
  const connectToken = url.pathname === '/api/integrations/github/token';
  const refreshBatch = url.pathname === '/api/integrations/git/refresh-batch';
  const createComment = url.pathname === '/api/integrations/github/comments';
  const resolve = url.pathname === '/api/integrations/git/resolve';
  const repos = url.pathname === '/api/integrations/github/repos';
  const items = url.pathname === '/api/integrations/github/items';
  const branches = url.pathname === '/api/integrations/github/branches';
  const commits = url.pathname === '/api/integrations/github/commits';
  const code = branches ? 'branches' : commits ? 'commits' : null;
  const boardRepo = url.pathname === '/api/integrations/github/board-repo';
  const createIssue = url.pathname === '/api/integrations/github/issues';
  const updateIssue = url.pathname === '/api/integrations/github/issues/state';
  if (!(list || disconnect || callback || start || connectToken || resolve || repos || items || code || createIssue || updateIssue || boardRepo || refreshBatch || createComment)) return;
  const methods = boardRepo ? ['GET', 'PUT']
    : [list || callback || repos || items || code ? 'GET' : disconnect ? 'DELETE' : updateIssue ? 'PATCH' : 'POST'];
  if (!methods.includes(request.method)) return json({ error: 'Method not allowed.' }, 405, { Allow: methods.join(', ') });
  if (callback) return finishGitHubOAuth(request, url);

  const user = getSessionUser(request);
  if (!user) return json({ error: 'Unauthorized' }, 401);
  const userId = user.user_id;
  if (list) return json({ integrations: listUserIntegrations(userId) });
  if (disconnect) {
    if (!getCurrentSessionUser(request, userId)) return json({ error: 'Unauthorized' }, 401);
    return json({ integrations: disconnectIntegration(userId, 'github') });
  }
  if (boardRepo) {
    const limiter = request.method === 'GET' ? githubReadLimiter : githubWriteLimiter;
    if (limiter.isLimited(userId)) return githubRateLimitResponse();
    return handleBoardRepo(request, url, userId);
  }
  if (repos || items || code || createIssue || updateIssue || createComment) {
    return handleGitHubResources(request, url, userId, { repos, items, code, createIssue, createComment });
  }

  const parsed = await readJson(request, refreshBatch ? 64 * 1024 : 8 * 1024);
  if (parsed.error) return json({ error: parsed.error }, parsed.status);
  if (!getCurrentSessionUser(request, userId)) return json({ error: 'Unauthorized' }, 401);
  try {
    if (refreshBatch) {
      if (githubWriteLimiter.isLimited(userId)) {
        return json({ error: 'Too many GitHub refresh requests. Try again later.' }, 429);
      }
      const result = await refreshGitBatchForUser(userId, parsed.body?.urls);
      return getCurrentSessionUser(request, userId) ? json(result) : json({ error: 'Unauthorized' }, 401);
    }
    if (resolve) {
      if (typeof parsed.body?.url !== 'string' || parsed.body.url.length > 4096) {
        return json({ error: 'A link URL is required.' }, 400);
      }
      if (!reserveLinkPreviewRequest(userId)) return json({ error: 'Too many link previews. Try again shortly.' }, 429);
      try {
        const preview = await resolveGitUrlForUser(userId, parsed.body.url);
        if (!getCurrentSessionUser(request, userId)) return json({ error: 'Unauthorized' }, 401);
        return json(preview);
      } finally {
        releaseLinkPreviewRequest(userId);
      }
    }

    if (isRateLimited(`github-integration:${userId}`)) {
      return json({ error: 'Too many connection attempts. Try again later.' }, 429);
    }
    const sessionHash = getSessionHash(request);
    if (start) {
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
  { repos, items, code, createIssue, createComment }: { repos: boolean; items: boolean; code: 'branches' | 'commits' | null; createIssue: boolean; createComment: boolean }
) {
  const reading = repos || items || code;
  if ((reading ? githubReadLimiter : githubWriteLimiter).isLimited(userId)) return githubRateLimitResponse();

  try {
    const query = url.searchParams.get('query')?.trim() ?? '';
    if (reading && query.length > 256) return json({ error: 'Search is limited to 256 characters.' }, 400);
    if (repos) {
      const result = await listGitHubReposForUser(userId, query);
      return getCurrentSessionUser(request, userId) ? json(result) : json({ error: 'Unauthorized' }, 401);
    }

    const parsed = reading ? null : await readJson(request, 16 * 1024);
    if (parsed?.error) return json({ error: parsed.error }, parsed.status);
    if (!getCurrentSessionUser(request, userId)) return json({ error: 'Unauthorized' }, 401);
    const owner = reading ? url.searchParams.get('owner') : parsed?.body?.owner;
    const repo = reading ? url.searchParams.get('repo') : parsed?.body?.repo;
    if (typeof owner !== 'string' || typeof repo !== 'string'
      || !GIT_OWNER_PATTERN.test(owner) || !GIT_REPO_PATTERN.test(repo)) {
      return json({ error: 'Enter a valid GitHub repository as owner/repo.' }, 400);
    }

    if (code) {
      const result = await listGitHubCodeForUser(userId, owner, repo, code, query);
      return getCurrentSessionUser(request, userId) ? json({ items: result }) : json({ error: 'Unauthorized' }, 401);
    }

    if (items) {
      const state = url.searchParams.get('state') ?? 'open';
      const kind = url.searchParams.get('kind') ?? 'all';
      if ((state !== 'open' && state !== 'closed' && state !== 'all')
        || (kind !== 'all' && kind !== 'issue' && kind !== 'pull_request')) {
        return json({ error: 'Enter a valid GitHub item type and state.' }, 400);
      }
      const result = await listGitHubItemsForUser(userId, owner, repo, { state, kind, query });
      return getCurrentSessionUser(request, userId) ? json({ items: result }) : json({ error: 'Unauthorized' }, 401);
    }

    if (createIssue) {
      const { title, body } = parsed?.body ?? {};
      if (typeof title !== 'string' || !title.trim() || title.length > 256
        || (body !== undefined && (typeof body !== 'string' || body.length > 2048))) {
        return json({ error: 'Enter a title of 1 to 256 characters and a description of at most 2048 characters.' }, 400);
      }
      return json(await createGitHubIssueForUser(userId, owner, repo, title.trim(), body), 201);
    }

    if (createComment) {
      const { number, body } = parsed?.body ?? {};
      if (!Number.isSafeInteger(number) || number < 1 || typeof body !== 'string' || !body.trim() || body.length > 2048) {
        return json({ error: 'Enter a valid issue number and a comment of 1 to 2048 characters.' }, 400);
      }
      const commentUrl = await createGitHubCommentForUser(userId, owner, repo, number, body);
      return json({ ok: true, commentUrl }, 201);
    }

    const { number, state } = parsed?.body ?? {};
    if (typeof number !== 'number' || !Number.isSafeInteger(number) || number < 1
      || (state !== 'open' && state !== 'closed')) {
      return json({ error: 'Enter a valid issue number and state.' }, 400);
    }
    return json(await updateGitHubIssueStateForUser(userId, owner, repo, number, state));
  } catch (error) {
    if (error instanceof IntegrationError) return json({ error: error.message }, error.status);
    throw error;
  }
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
