import {
  GIT_LABEL_COLOR_PATTERN, GIT_OWNER_PATTERN, GIT_REPO_PATTERN, GIT_SHA_PATTERN, isValidGitCardData
} from '../../../shared/domain/gitCard';
import type { GitCardData, GitCiStatus, GitHubLinkPreview, GitReviewStatus } from '../../../shared/domain/gitCard';
import { fetchGitHubJson, IntegrationError } from '../github-http';
import type { GitHubProvider, GitResourceRef } from './types';

function parseUrl(rawUrl: string): GitResourceRef | null {
  if (typeof rawUrl !== 'string' || rawUrl.length > 4096) return null;
  let url: URL;
  try { url = new URL(rawUrl); } catch { return null; }
  if (url.origin !== 'https://github.com' || url.username || url.password) return null;
  const [, owner, repo, section, id, ...tail] = url.pathname.replace(/\/+$/, '').split('/');
  if (!owner || !repo || !GIT_OWNER_PATTERN.test(owner) || !GIT_REPO_PATTERN.test(repo)) return null;
  const base = { provider: 'github' as const, owner, repo, url: `https://github.com/${owner}/${repo}` };
  if (!section && url.pathname.replace(/\/+$/, '') === `/${owner}/${repo}`) return { ...base, kind: 'repository' };
  if (section === 'tree' && id) return parseBranch(base, [id, ...tail].join('/'));
  return parseGitHubResource(base, section, id, tail);
}

type GitHubRepositoryRef = Pick<GitResourceRef, 'provider' | 'owner' | 'repo' | 'url'>;

function parseGitHubResource(base: GitHubRepositoryRef, section: string, id: string, tail: string[]): GitResourceRef | null {
  if (section === 'commit' && id && tail.length === 0 && GIT_SHA_PATTERN.test(id)) {
    const commitSha = id.toLowerCase();
    return { ...base, kind: 'commit', commitSha, url: `${base.url}/commit/${commitSha}` };
  }
  const kind = section === 'issues' ? 'issue' : section === 'pull' ? 'pull_request' : null;
  if (!kind || !id || !/^\d+$/.test(id)) return null;
  const number = Number(id);
  if (!Number.isSafeInteger(number) || number < 1) return null;
  return { ...base, kind, number, url: `${base.url}/${section}/${number}` };
}

function parseBranch(base: GitHubRepositoryRef, encoded: string): GitResourceRef | null {
  try {
    const branchName = decodeURIComponent(encoded);
    if (branchName.length > 1024 || branchName.includes('..') || /\s/.test(branchName)
      || Array.from(branchName).some(character => {
        const code = character.charCodeAt(0);
        return code < 0x20 || code === 0x7f;
      })
      || branchName.split('/').some(part => !part || part.startsWith('.'))) return null;
    return { ...base, kind: 'branch', branchName, url: `${base.url}/tree/${encodeBranch(branchName)}` };
  } catch { return null; }
}

const encodeBranch = (name: string) => name.split('/').map(encodeURIComponent).join('/');

function requestOptions(token?: string, method?: 'POST' | 'PATCH', body?: object): RequestInit {
  return {
    method,
    body: body && JSON.stringify(body),
    headers: {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'Milaboard',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {})
    }
  };
}

function request(path: string, token?: string, method?: 'POST' | 'PATCH', body?: object) {
  return fetchGitHubJson(`https://api.github.com${path}`, requestOptions(token, method, body));
}

function requestList(path: string, token?: string) {
  return fetchGitHubJson(`https://api.github.com${path}`, requestOptions(token), true);
}

function repoPath(owner: string, repo: string) {
  if (!GIT_OWNER_PATTERN.test(owner) || !GIT_REPO_PATTERN.test(repo)) {
    throw new IntegrationError('Enter a valid GitHub repository.', 400);
  }
  return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
}

const boundedText = (value: unknown, max: number) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const field = (value: unknown, key: string) => value && typeof value === 'object'
  ? (value as Record<string, unknown>)[key] : undefined;
const count = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;

export function toGitHubCard(ref: GitResourceRef, data: Record<string, unknown>): GitCardData {
  const repository = ref.kind === 'repository';
  const pull = ref.kind === 'pull_request';
  const card: GitCardData = {
    provider: 'github',
    kind: ref.kind,
    owner: ref.owner,
    repo: ref.repo,
    title: boundedText(repository ? data.name : data.title, 256)
      || (repository ? ref.repo : `#${ref.number}`),
    description: boundedText(repository ? data.description : data.body, 2048),
    labels: Array.isArray(data.labels) ? data.labels.flatMap(label => {
      const name = boundedText(field(label, 'name'), 100);
      const color = field(label, 'color');
      return name && typeof color === 'string' && GIT_LABEL_COLOR_PATTERN.test(color) ? [{ name, color }] : [];
    }).slice(0, 8) : [],
    assignees: Array.isArray(data.assignees) ? data.assignees.map(user => boundedText(field(user, 'login'), 100)).filter(Boolean).slice(0, 5) : [],
    author: boundedText(field(repository ? data.owner : data.user, 'login'), 100),
    updatedAt: boundedText(repository ? (data.pushed_at ?? data.updated_at) : data.updated_at, 24),
    syncedAt: new Date().toISOString(),
    ...(repository ? repositoryDetails(data) : issueDetails(ref, data, pull))
  };
  if (!isValidGitCardData(card)) throw new IntegrationError('GitHub returned invalid resource details.', 502);
  return card;
}

function repositoryDetails(data: Record<string, unknown>): Partial<GitCardData> {
  return {
    starCount: count(data.stargazers_count),
    forkCount: count(data.forks_count),
    openIssuesCount: count(data.open_issues_count),
    isPrivate: Boolean(data.private),
    ...(data.archived === true ? { archived: true } : {}),
    defaultBranch: boundedText(data.default_branch, 100) || undefined,
    license: (() => {
      const spdx = boundedText(field(data.license, 'spdx_id'), 64);
      return spdx && spdx !== 'NOASSERTION' ? spdx : undefined;
    })(),
    ...(Array.isArray(data.topics) ? {
      topics: data.topics.map(topic => boundedText(topic, 50)).filter(Boolean).slice(0, 6)
    } : {}),
    language: boundedText(data.language, 100) || undefined
  };
}

function issueDetails(ref: GitResourceRef, data: Record<string, unknown>, pull: boolean): Partial<GitCardData> {
  return {
    number: ref.number,
    state: pull && data.merged === true ? 'merged'
      : data.state === 'closed' ? 'closed'
      : pull && data.draft === true ? 'draft' : 'open',
    commentCount: count(data.comments),
    ...(pull ? {
      headBranch: boundedText(field(data.head, 'ref'), 1024) || undefined,
      baseBranch: boundedText(field(data.base, 'ref'), 1024) || undefined
    } : {})
  };
}

function codePreview(ref: GitResourceRef, data: Record<string, unknown>, summary = false): GitHubLinkPreview {
  const branch = ref.kind === 'branch';
  const commit = branch ? data.commit : data;
  const details = field(commit, 'commit');
  const message = field(details, 'message');
  const [subject, ...body] = typeof message === 'string' ? message.split(/\r?\n/) : [];
  const commitSha = boundedText(field(commit, 'sha'), 41) || ref.commitSha;
  const branchName = branch ? ref.branchName : undefined;
  const syncedAt = new Date().toISOString();
  const git: GitCardData = {
    provider: ref.provider, kind: ref.kind, owner: ref.owner, repo: ref.repo, branchName, commitSha,
    title: boundedText(branchName ?? subject, 256) || commitSha || 'Commit',
    description: branch ? '' : boundedText(body.join('\n'), 2048),
    labels: [], assignees: [],
    author: boundedText(field(field(commit, 'author'), 'login') ?? field(field(details, 'author'), 'name'), 100),
    updatedAt: boundedText(field(field(details, 'committer'), 'date') ?? field(field(details, 'author'), 'date'), 24)
      || (summary ? syncedAt : ''),
    syncedAt,
    ...(branch && typeof data.protected === 'boolean' ? { isProtected: data.protected } : {})
  };
  if (!isValidGitCardData(git)) throw new IntegrationError('GitHub returned invalid resource details.', 502);
  return { url: ref.url, title: git.title, description: git.description, siteName: 'GitHub', mediaType: 'NO_MEDIA', git };
}

function checkStatus(value: unknown): GitCiStatus | undefined {
  if (!Array.isArray(value)) return;
  if (value.some(check => field(check, 'status') === 'completed'
    && ['failure', 'timed_out', 'cancelled', 'action_required'].some(state => state === field(check, 'conclusion')))) return 'failure';
  if (value.some(check => ['queued', 'in_progress'].some(state => state === field(check, 'status')))) return 'pending';
  if (value.some(check => field(check, 'status') === 'completed'
    && ['success', 'neutral', 'skipped'].some(state => state === field(check, 'conclusion')))) return 'success';
}

function reviewStatus(reviews: Record<string, unknown>[]): GitReviewStatus | undefined {
  const latest = new Map<string, unknown>();
  for (const review of reviews) {
    const login = boundedText(field(review.user, 'login'), 100);
    if (login && ['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].some(state => state === review.state)) {
      latest.set(login.toLowerCase(), review.state);
    }
  }
  const states = [...latest.values()];
  if (states.includes('CHANGES_REQUESTED')) return 'changes_requested';
  if (states.includes('APPROVED')) return 'approved';
}

function itemPreview(owner: string, repo: string, data: Record<string, unknown>): GitHubLinkPreview {
  const kind = data.pull_request ? 'pull_request' : 'issue';
  const number = count(data.number);
  const url = `https://github.com/${owner}/${repo}/${kind === 'issue' ? 'issues' : 'pull'}/${number}`;
  const git = toGitHubCard({ provider: 'github', owner, repo, number, kind, url }, data);
  return { url, title: git.title, description: git.description, siteName: 'GitHub', mediaType: 'NO_MEDIA', git };
}

function matches(query: string, ...values: string[]) {
  return values.some(value => value.toLowerCase().includes(query));
}

export const githubProvider: GitHubProvider = {
  id: 'github',
  displayName: 'GitHub',
  parseUrl,
  async fetchResource(ref, token) {
    const root = repoPath(ref.owner, ref.repo);
    const path = ref.kind === 'repository' ? root : `${root}/${ref.kind === 'pull_request' ? 'pulls' : 'issues'}/${ref.number}`;
    if (ref.kind === 'branch' && ref.branchName) {
      return codePreview(ref, await request(`${root}/branches/${encodeURIComponent(ref.branchName)}`, token)).git;
    }
    if (ref.kind === 'commit' && ref.commitSha && GIT_SHA_PATTERN.test(ref.commitSha)) {
      return codePreview(ref, await request(`${root}/commits/${ref.commitSha}`, token)).git;
    }
    const data = await request(path, token);
    const card = toGitHubCard(ref, data);
    if (ref.kind !== 'pull_request') return card;
    const sha = field(data.head, 'sha');
    const [ciStatus, review] = await Promise.all([
      typeof sha === 'string' && GIT_SHA_PATTERN.test(sha)
        ? request(`${root}/commits/${sha}/check-runs?per_page=20`, token).then(result => checkStatus(result.check_runs)).catch(() => undefined)
        : undefined,
      requestList(`${path}/reviews?per_page=20`, token).then(reviewStatus).catch(() => undefined)
    ]);
    return { ...card, ciStatus, reviewStatus: review };
  },
  async listRepositories(token, query = '') {
    const rows = await requestList('/user/repos?sort=updated&per_page=30', token);
    return rows.slice(0, 30).flatMap(row => {
      const owner = boundedText(field(row.owner, 'login'), 39);
      const repo = boundedText(row.name, 100);
      if (!GIT_OWNER_PATTERN.test(owner) || !GIT_REPO_PATTERN.test(repo)) return [];
      const fullName = `${owner}/${repo}`;
      const description = boundedText(row.description, 2048);
      if (!matches(query.toLowerCase(), fullName, description)) return [];
      return [{
        owner, repo, fullName, description, isPrivate: row.private === true,
        openIssuesCount: count(row.open_issues_count), starCount: count(row.stargazers_count),
        language: boundedText(row.language, 100), updatedAt: boundedText(row.updated_at, 24),
        url: `https://github.com/${fullName}`
      }];
    });
  },
  async listItems(owner, repo, { state = 'open', kind = 'all', query = '' }, token) {
    const rows = await requestList(`${repoPath(owner, repo)}/issues?state=${encodeURIComponent(state)}&per_page=30`, token);
    return rows.slice(0, 30).map(row => itemPreview(owner, repo, row)).filter(({ git }) =>
      (kind === 'all' || kind === git.kind)
      && matches(query.toLowerCase(), git.title, git.description, `#${git.number}`, String(git.number)));
  },
  async listBranches(owner, repo, query = '', token) {
    const rows = await requestList(`${repoPath(owner, repo)}/branches?per_page=30`, token);
    return rows.slice(0, 30).flatMap(row => {
      const name = boundedText(row.name, 1025);
      if (!name || !matches(query.toLowerCase(), name)) return [];
      const ref = parseUrl(`https://github.com/${owner}/${repo}/tree/${encodeBranch(name)}`);
      return ref?.kind === 'branch' ? [codePreview(ref, row, true)] : [];
    });
  },
  async listCommits(owner, repo, query = '', token) {
    const rows = await requestList(`${repoPath(owner, repo)}/commits?per_page=30`, token);
    return rows.slice(0, 30).flatMap(row => {
      const sha = boundedText(row.sha, 41);
      if (!GIT_SHA_PATTERN.test(sha)) return [];
      const ref = parseUrl(`https://github.com/${owner}/${repo}/commit/${sha}`);
      if (!ref) return [];
      const preview = codePreview(ref, row);
      return matches(query.toLowerCase(), sha, preview.title, preview.description) ? [preview] : [];
    });
  },
  async createIssue(owner, repo, { title, body }, token) {
    if (!title.trim() || title.length > 256 || (body !== undefined && body.length > 2048)) {
      throw new IntegrationError('Enter an issue title and a description of at most 2048 characters.', 400);
    }
    const data = await request(`${repoPath(owner, repo)}/issues`, token, 'POST', { title, body });
    return itemPreview(owner, repo, data);
  },
  async createComment(owner, repo, number, body, token) {
    if (!Number.isSafeInteger(number) || number < 1 || !body.trim() || body.length > 2048) {
      throw new IntegrationError('Enter a valid issue number and a comment of 1 to 2048 characters.', 400);
    }
    const data = await request(`${repoPath(owner, repo)}/issues/${number}/comments`, token, 'POST', { body });
    if (typeof data.html_url !== 'string' || !data.html_url.startsWith('https://github.com/')) {
      throw new IntegrationError('GitHub returned invalid comment details.', 502);
    }
    return data.html_url;
  },
  async updateIssueState(owner, repo, number, state, token) {
    const path = `${repoPath(owner, repo)}/issues/${number}`;
    if (!Number.isSafeInteger(number) || number < 1) throw new IntegrationError('Enter a valid issue number.', 400);
    const current = await request(path, token);
    if (current.pull_request) throw new IntegrationError('This action only supports GitHub issues.', 400);
    const data = await request(path, token, 'PATCH', { state });
    return itemPreview(owner, repo, data).git;
  },
  async getViewer(token) {
    const data = await request('/user', token);
    const username = boundedText(data.login, 100);
    if (!username || typeof data.id !== 'number' || !Number.isSafeInteger(data.id) || data.id < 1) {
      throw new IntegrationError('GitHub returned invalid account details.', 502);
    }
    return { accountId: String(data.id), username, avatarUrl: boundedText(data.avatar_url, 2048) };
  }
};
