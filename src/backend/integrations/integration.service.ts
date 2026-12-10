import { randomBytes } from 'node:crypto';
import type { GitCardData, GitHubItemFilters } from '../../shared/domain/gitCard';
import { githubIntegrationCallbackPath } from '../../shared/api/routes';
import { getSessionHash, getSessionUser, hashSessionToken, isSessionActive } from '../auth/session.service';
import { getBoardAccess } from '../boards/access.service';
import { getEffectiveGitHubConfig } from './github-config';
import { db } from '../database/connection';
import { parseCookies } from '../http/cookies';
import { githubProvider } from './git/github.provider';
import { getGitProvider, listGitProviders, parseGitUrl } from './git/registry';
import type { GitProviderId } from './git/types';
import { fetchGitHubJson, IntegrationError } from './github-http';
import { integrationsStore } from './integrations-instance';
import { decryptToken, encryptToken, isTokenStorageConfigured } from './token-crypto';

const providerId = githubProvider.id;
const settingsPath = '/account/settings';
const stateCookie = 'github_integration_state';
const stateLifetime = 600;

function oauthCookie(state: string, maxAge: number) {
  const secure = getEffectiveGitHubConfig().redirectUri.startsWith('https:') ? '; Secure' : '';
  return `${stateCookie}=${state}; HttpOnly; SameSite=Lax; Path=${githubIntegrationCallbackPath}; Max-Age=${maxAge}${secure}`;
}

export function listUserIntegrations(userId: string) {
  const { oauthConfigured, tokenStorageConfigured } = getEffectiveGitHubConfig();
  return listGitProviders().map(provider => {
    const row = integrationsStore().getStatus(userId, provider.id);
    return {
      provider: provider.id,
      displayName: provider.displayName,
      oauthConfigured,
      tokenStorageConfigured,
      connected: Boolean(row),
      username: row?.external_username ?? null,
      connectedAt: row ? row.created_at.replace(' ', 'T') + 'Z' : null
    };
  });
}

async function saveGitHubToken(userId: string, rawToken: unknown, sessionHash: string, scopes = '') {
  if (!isTokenStorageConfigured()) throw new IntegrationError('Integration token storage is unavailable.', 503);
  const token = typeof rawToken === 'string' ? rawToken.trim() : '';
  if (!/^[\x21-\x7e]{1,2048}$/.test(token)) throw new IntegrationError('Enter a valid GitHub access token.', 400);
  const viewer = await githubProvider.getViewer(token);
  const encrypted = encryptToken(token);
  // Serialize the credential write with account deletion in the board database.
  db.transaction(() => {
    if (!isSessionActive(sessionHash, userId)) throw new IntegrationError('Unauthorized', 401);
    integrationsStore().upsertToken(userId, providerId, viewer, encrypted, scopes);
  }).immediate();
}

export async function connectGitHubToken(userId: string, rawToken: unknown, sessionHash: string) {
  await saveGitHubToken(userId, rawToken, sessionHash);
  return listUserIntegrations(userId);
}

export function disconnectIntegration(userId: string, provider: GitProviderId) {
  integrationsStore().deleteIntegration(userId, provider);
  return listUserIntegrations(userId);
}

export function startGitHubOAuth(userId: string, sessionHash: string, returnTo: unknown) {
  const github = getEffectiveGitHubConfig();
  if (!github.oauthConfigured || !github.tokenStorageConfigured) throw new IntegrationError('GitHub OAuth is unavailable.', 503);
  const destination = returnTo === '/account/integrations' ? returnTo : settingsPath;
  const state = randomBytes(32).toString('hex');
  integrationsStore().saveOAuthState(hashSessionToken(state), providerId, userId, sessionHash, destination,
    new Date(Date.now() + stateLifetime * 1000).toISOString());
  const authorizationUrl = new URL('https://github.com/login/oauth/authorize');
  authorizationUrl.search = new URLSearchParams({
    client_id: github.clientId,
    redirect_uri: github.redirectUri,
    scope: 'repo',
    state
  }).toString();
  return { authorizationUrl: authorizationUrl.href, cookie: oauthCookie(state, stateLifetime) };
}

export async function finishGitHubOAuth(request: Request, url: URL) {
  let returnTo = settingsPath;
  const redirect = (result: string) => new Response(null, {
    status: 303,
    headers: {
      Location: `${returnTo}?tab=integrations&github=${result}`,
      'Set-Cookie': oauthCookie('', 0),
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer'
    }
  });
  const github = getEffectiveGitHubConfig();
  if (!github.oauthConfigured || !github.tokenStorageConfigured) return redirect('unavailable');
  const sessionHash = getSessionHash(request);
  const user = getSessionUser(request);
  const state = url.searchParams.get('state');
  const cookie = parseCookies(request.headers.get('cookie'))[stateCookie];
  if (!user || !sessionHash || !state || !/^[a-f0-9]{64}$/.test(state) || state !== cookie) return redirect('invalid_state');
  const saved = integrationsStore().consumeOAuthState(hashSessionToken(state), providerId, user.user_id, sessionHash);
  if (!saved) return redirect('invalid_state');
  returnTo = saved.return_to === '/account/integrations' ? saved.return_to : settingsPath;
  if (url.searchParams.get('error') === 'access_denied') return redirect('denied');
  const code = url.searchParams.get('code');
  if (!code || code.length > 1024) return redirect('failed');
  try {
    const token = await fetchGitHubJson('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { Accept: 'application/json', 'User-Agent': 'Milaboard' },
      body: new URLSearchParams({
        client_id: github.clientId,
        client_secret: github.clientSecret,
        redirect_uri: github.redirectUri,
        code
      })
    });
    if (token.error || !token.access_token) return redirect('failed');
    await saveGitHubToken(user.user_id, token.access_token, sessionHash,
      typeof token.scope === 'string' ? token.scope.slice(0, 2048) : '');
    return redirect('connected');
  } catch {
    return redirect('failed');
  }
}

function getGitToken(userId: string, provider: GitProviderId = providerId) {
  const stored = isTokenStorageConfigured() ? integrationsStore().getToken(userId, provider) : null;
  if (stored) {
    try { return decryptToken(stored); } catch { return undefined; }
  }
}

function requireGitHubToken(userId: string) {
  const token = getGitToken(userId);
  if (!token) throw new IntegrationError('Connect GitHub in Integrations to make this change.', 403);
  return token;
}

async function withPublicFallback<T>(token: string | undefined, fetchResource: (token?: string) => Promise<T>) {
  try {
    return await fetchResource(token);
  } catch (error) {
    if (token && error instanceof IntegrationError && [403, 404, 422, 429].includes(error.status)) {
      return fetchResource().catch(() => { throw error; });
    }
    throw error;
  }
}

export async function listGitHubReposForUser(userId: string, query?: string) {
  const token = getGitToken(userId);
  return { connected: Boolean(token), repos: token ? await githubProvider.listRepositories(token, query) : [] };
}

export function listGitHubItemsForUser(userId: string, owner: string, repo: string, options: GitHubItemFilters) {
  return withPublicFallback(getGitToken(userId), token => githubProvider.listItems(owner, repo, options, token));
}

export function listGitHubCodeForUser(userId: string, owner: string, repo: string, kind: 'branches' | 'commits', query: string) {
  return withPublicFallback(getGitToken(userId), token => kind === 'branches'
    ? githubProvider.listBranches(owner, repo, query, token)
    : githubProvider.listCommits(owner, repo, query, token));
}

export function getGitHubBoardRepo(userId: string, boardId: string) {
  const access = getBoardAccess(userId, boardId);
  if (!access || access.trashed) throw new IntegrationError('Board not found.', 404);
  return integrationsStore().getBoardRepo(access.boardId, providerId);
}

export function setGitHubBoardRepo(userId: string, boardId: string, owner: string, repo: string) {
  const access = getBoardAccess(userId, boardId);
  if (!access || access.trashed) throw new IntegrationError('Board not found.', 404);
  if (access.readOnly || (access.role !== 'owner' && access.role !== 'editor')) {
    throw new IntegrationError('Board edit access is required.', 403);
  }
  const store = integrationsStore();
  if (!owner && !repo) {
    store.clearBoardRepo(access.boardId, providerId);
    return null;
  }
  store.setBoardRepo(access.boardId, providerId, owner, repo, userId);
  return { owner, repo };
}

export function createGitHubIssueForUser(userId: string, owner: string, repo: string, title: string, body?: string) {
  return githubProvider.createIssue(owner, repo, { title, body }, requireGitHubToken(userId));
}

export function updateGitHubIssueStateForUser(userId: string, owner: string, repo: string, number: number, state: 'open' | 'closed') {
  return githubProvider.updateIssueState(owner, repo, number, state, requireGitHubToken(userId));
}

export async function resolveGitUrlForUser(userId: string, rawUrl: string) {
  const ref = parseGitUrl(rawUrl);
  if (!ref) throw new IntegrationError('Enter a GitHub repository, issue, pull request, branch, or commit URL.', 400);
  const provider = getGitProvider(ref.provider);
  const git = await withPublicFallback(getGitToken(userId, provider.id), token => provider.fetchResource(ref, token));
  return { url: new URL(rawUrl).href, title: git.title, description: git.description, siteName: provider.displayName, mediaType: 'NO_MEDIA' as const, git };
}

export async function canReadGitHubResource(userId: string, url: string) {
  const ref = githubProvider.parseUrl(url);
  const token = getGitToken(userId);
  if (!ref || !token) return false;
  try {
    await githubProvider.fetchResource(ref, token);
    return true;
  } catch {
    return false;
  }
}

export function createGitHubCommentForUser(userId: string, owner: string, repo: string, number: number, body: string) {
  return githubProvider.createComment(owner, repo, number, body, requireGitHubToken(userId));
}

export async function refreshGitBatchForUser(userId: string, urls: unknown) {
  if (!Array.isArray(urls) || urls.length < 1 || urls.length > 15
    || new Set(urls).size !== urls.length || !urls.every(url => typeof url === 'string' && parseGitUrl(url))) {
    throw new IntegrationError('Enter 1 to 15 unique GitHub resource URLs.', 400);
  }
  const results: Record<string, GitCardData> = {};
  let failed = 0;
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(3, urls.length) }, async () => {
    while (next < urls.length) {
      const url = urls[next++];
      try {
        results[url] = (await resolveGitUrlForUser(userId, url)).git;
      } catch {
        failed++;
      }
    }
  }));
  return { results, failed };
}
