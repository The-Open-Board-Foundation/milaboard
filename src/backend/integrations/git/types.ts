import type { GitCardData, GitProviderId, GitResourceKind, GitHubRepositorySummary, GitHubItemFilters, GitHubLinkPreview } from '../../../shared/domain/gitCard';

export type { GitProviderId, GitResourceKind, GitResourceState } from '../../../shared/domain/gitCard';

export type GitResourceRef = {
  provider: GitProviderId;
  kind: GitResourceKind;
  owner: string;
  repo: string;
  number?: number;
  branchName?: string;
  commitSha?: string;
  url: string;
};

export type GitViewer = { accountId: string; username: string; avatarUrl: string };

export interface GitProvider {
  id: GitProviderId;
  displayName: string;
  parseUrl(url: string): GitResourceRef | null;
  fetchResource(ref: GitResourceRef, token?: string): Promise<GitCardData>;
  getViewer(token: string): Promise<GitViewer>;
}

export interface GitHubProvider extends GitProvider {
  listRepositories(token: string, query?: string): Promise<GitHubRepositorySummary[]>;
  listItems(owner: string, repo: string, options: GitHubItemFilters, token?: string): Promise<GitHubLinkPreview[]>;
  listBranches(owner: string, repo: string, query?: string, token?: string): Promise<GitHubLinkPreview[]>;
  listCommits(owner: string, repo: string, query?: string, token?: string): Promise<GitHubLinkPreview[]>;
  createIssue(owner: string, repo: string, input: { title: string; body?: string }, token: string): Promise<GitHubLinkPreview>;
  createComment(owner: string, repo: string, number: number, body: string, token: string): Promise<string>;
  updateIssueState(owner: string, repo: string, number: number, state: 'open' | 'closed', token: string): Promise<GitCardData>;
}
