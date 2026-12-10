export type GitProviderId = 'github';
export type GitResourceKind = 'issue' | 'pull_request' | 'repository' | 'branch' | 'commit';
export type GitResourceState = 'open' | 'closed' | 'merged' | 'draft';

export type GitCiStatus = 'success' | 'failure' | 'pending';
export type GitReviewStatus = 'approved' | 'changes_requested' | 'review_required';

export type GitCardLabel = { name: string; color: string };

export type GitCardData = {
  provider: GitProviderId;
  kind: GitResourceKind;
  owner: string;
  repo: string;
  number?: number;
  headBranch?: string;
  baseBranch?: string;
  ciStatus?: GitCiStatus;
  reviewStatus?: GitReviewStatus;
  branchName?: string;
  commitSha?: string;
  isProtected?: boolean;
  state?: GitResourceState;
  title: string;
  description: string;
  labels: GitCardLabel[];
  assignees: string[];
  author: string;
  commentCount?: number;
  starCount?: number;
  forkCount?: number;
  openIssuesCount?: number;
  isPrivate?: boolean;
  archived?: boolean;
  defaultBranch?: string;
  license?: string;
  topics?: string[];
  language?: string;
  updatedAt: string;
  syncedAt: string;
};

export const GIT_OWNER_PATTERN = /^[a-z\d][a-z\d-]{0,38}$/i;
export const GIT_REPO_PATTERN = /^(?!\.{1,2}$)[a-z\d_.-]{1,100}$/i;
export const GIT_SHA_PATTERN = /^[a-f\d]{7,40}$/i;
export const GIT_LABEL_COLOR_PATTERN = /^[a-f\d]{6}$/i;

const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value));
const isText = (value: unknown, max: number, min = 0): value is string =>
  typeof value === 'string' && value.length >= min && value.length <= max;
const isCount = (value: unknown, min = 0): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= min;
const isTimestamp = (value: unknown) =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(value)
  && Number.isFinite(Date.parse(value));

const fields = new Set([
  'provider', 'kind', 'owner', 'repo', 'number', 'state', 'title', 'description',
  'headBranch', 'baseBranch', 'ciStatus', 'reviewStatus', 'branchName', 'commitSha', 'isProtected',
  'labels', 'assignees', 'author', 'commentCount', 'starCount', 'forkCount', 'openIssuesCount',
  'isPrivate', 'archived', 'defaultBranch', 'license', 'topics', 'language', 'updatedAt', 'syncedAt'
]);

const validGitCardFields = (value: Record<string, unknown>) => {
  return !(Object.keys(value).some(key => !fields.has(key)) || value.provider !== 'github'
    || !isText(value.owner, 39, 1) || !GIT_OWNER_PATTERN.test(value.owner)
    || !isText(value.repo, 100, 1) || !GIT_REPO_PATTERN.test(value.repo)
    || !isText(value.title, 256, 1) || !isText(value.description, 2048) || !isText(value.author, 100)
    || !isTimestamp(value.updatedAt) || !isTimestamp(value.syncedAt)
    || !Array.isArray(value.labels) || value.labels.length > 8
    || !Array.from(value.labels).every(label => isObject(label) && Object.keys(label).length === 2
      && isText(label.name, 100, 1) && isText(label.color, 6, 6) && GIT_LABEL_COLOR_PATTERN.test(label.color))
    || !Array.isArray(value.assignees) || value.assignees.length > 5
    || !Array.from(value.assignees).every(assignee => isText(assignee, 100, 1)));
};

const validRepositoryDetails = (value: Record<string, unknown>) => {
  return value.number === undefined && value.state === undefined && value.commentCount === undefined
    && isCount(value.starCount)
    && (value.forkCount === undefined || isCount(value.forkCount))
    && (value.openIssuesCount === undefined || isCount(value.openIssuesCount))
    && (value.isPrivate === undefined || typeof value.isPrivate === 'boolean')
    && (value.archived === undefined || typeof value.archived === 'boolean')
    && (value.defaultBranch === undefined || isText(value.defaultBranch, 100, 1))
    && (value.license === undefined || isText(value.license, 64, 1))
    && (value.topics === undefined || (Array.isArray(value.topics) && value.topics.length <= 6
      && Array.from(value.topics).every(topic => isText(topic, 50, 1))))
    && (value.language === undefined || isText(value.language, 100, 1));
};

const optionalBranch = (name: unknown) => name === undefined || isText(name, 1024, 1);

const repositoryFields = ['starCount', 'forkCount', 'openIssuesCount', 'isPrivate', 'archived', 'defaultBranch', 'license', 'topics', 'language'];
const pullRequestFields = ['headBranch', 'baseBranch', 'ciStatus', 'reviewStatus'];

const validPullRequestDetails = (value: Record<string, unknown>) =>
  optionalBranch(value.headBranch) && optionalBranch(value.baseBranch)
  && (value.ciStatus === undefined || ['success', 'failure', 'pending'].some(status => status === value.ciStatus))
  && (value.reviewStatus === undefined || ['approved', 'changes_requested', 'review_required'].some(status => status === value.reviewStatus));

const validIssueDetails = (value: Record<string, unknown>) =>
  isCount(value.number, 1) && isCount(value.commentCount)
  && (value.state === 'open' || value.state === 'closed'
    || (value.kind === 'pull_request' && (value.state === 'merged' || value.state === 'draft')));

const validGitRevision = (value: Record<string, unknown>, hasFields: (...keys: string[]) => boolean) => {
  return !hasFields('number', 'state', 'commentCount', ...repositoryFields)
    && (value.commitSha === undefined || (typeof value.commitSha === 'string' && GIT_SHA_PATTERN.test(value.commitSha)))
    && (value.kind === 'branch'
      ? optionalBranch(value.branchName) && (value.isProtected === undefined || typeof value.isProtected === 'boolean')
      : !hasFields('branchName', 'isProtected'));
};

export function isValidGitCardData(value: unknown): value is GitCardData {
  if (!isObject(value) || !validGitCardFields(value)) return false;

  const hasFields = (...keys: string[]) => keys.some(key => value[key] !== undefined);
  if (value.kind === 'pull_request' ? !validPullRequestDetails(value) : hasFields(...pullRequestFields)) return false;

  if (value.kind === 'branch' || value.kind === 'commit') return validGitRevision(value, hasFields);
  if (hasFields('branchName', 'commitSha', 'isProtected')) return false;

  if (value.kind === 'repository') return validRepositoryDetails(value);
  return (value.kind === 'issue' || value.kind === 'pull_request')
    && !hasFields(...repositoryFields)
    && validIssueDetails(value);
}

export type GitHubRepositorySummary = {
  owner: string;
  repo: string;
  fullName: string;
  description: string;
  isPrivate: boolean;
  openIssuesCount: number;
  starCount: number;
  language: string;
  updatedAt: string;
  url: string;
};

export type GitHubItemFilters = {
  state?: 'open' | 'closed' | 'all';
  kind?: 'all' | 'issue' | 'pull_request';
  query?: string;
};

export type GitHubLinkPreview = {
  url: string;
  title: string;
  description: string;
  siteName: 'GitHub';
  mediaType: 'NO_MEDIA';
  git: GitCardData;
};

export type GitAttachment = { id: string; url: string; git: GitCardData };

export function isValidGitAttachments(value: unknown): value is GitAttachment[] {
  if (!Array.isArray(value) || value.length > 10) return false;
  const ids = new Set<string>();
  return Array.from(value).every(attachment => {
    if (!isObject(attachment) || Object.keys(attachment).length !== 3
      || !isText(attachment.id, 64, 1) || ids.has(attachment.id)
      || !isText(attachment.url, 4096, 1) || !attachment.url.startsWith('https://github.com/')
      || !isValidGitCardData(attachment.git)) return false;
    try {
      const url = new URL(attachment.url);
      if (url.origin !== 'https://github.com' || url.pathname === '/') return false;
    } catch { return false; }
    ids.add(attachment.id);
    return true;
  });
}
