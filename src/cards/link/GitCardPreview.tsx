import { useEffect, useRef, useState } from 'react';
import { Button, Input } from '@the-open-board-foundation/milaboard-design/react';
import {
  Archive, CheckCircle2, ChevronDown, ChevronUp, CircleDot, Code2, GitBranch, GitFork, Globe,
  Lock, MessageSquare, RefreshCw, RotateCcw, Scale, Star, User, Users
} from 'lucide-react';
import { githubCommentsPath, githubIssueStatePath, resolveGitIntegrationPath } from '../../shared/api/routes';
import { isValidGitCardData } from '../../shared/domain/gitCard';
import type { GitCardData, GitResourceState } from '../../shared/domain/gitCard';
import { GitResourceBadges } from '../../frontend/features/items/GitAttachmentBadges';
import { api } from '../../frontend/lib/api';
import { ICON_SIZE } from '../../frontend/lib/uiScale';
import { normalizeLinkPreviewResult } from './linkPreviewMetadata';

const states = {
  open: { label: 'Open', className: 'border-success text-heading' },
  closed: { label: 'Closed', className: 'border-danger text-heading' },
  merged: { label: 'Merged', className: 'border-edge-focus text-heading' },
  draft: { label: 'Draft', className: 'border-menu-border text-label' }
};

function formatRelativeTime(iso: string) {
  const timestamp = Date.parse(iso);
  if (!Number.isFinite(timestamp)) return '';
  const diffSeconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSeconds < 60) return 'just now';
  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) return `${diffMinutes}m ago`;
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) return `${diffDays}d ago`;
  const date = new Date(timestamp);
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: diffDays > 300 ? 'numeric' : undefined });
}

function cleanMarkdownSnippet(raw: string) {
  return raw
    .replace(/```[\s\S]*?```/g, ' [code] ')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_~>-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function GitStateBadge({ state }: { state: GitResourceState }) {
  const { label, className } = states[state];
  return <span className={`inline-flex shrink-0 items-center rounded-full border bg-hover-soft px-2 py-0.5 text-ui-2xs font-semibold ${className}`}>{label}</span>;
}

type GitCardPreviewProps = {
  git: GitCardData;
  url: string;
  onRefresh?: (git: GitCardData) => void;
};

function GitRepositoryDetails({ git, topics }: { git: GitCardData; topics: string[] }) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5">
        {git.isPrivate !== undefined && (
          <span className="inline-flex items-center gap-1 rounded-full border border-menu-border bg-hover-soft px-2 py-0.5 font-medium text-heading">
            {git.isPrivate ? <Lock size={ICON_SIZE.sm} aria-hidden="true" /> : <Globe size={ICON_SIZE.sm} aria-hidden="true" />}
            {git.isPrivate ? 'Private' : 'Public'}
          </span>
        )}
        {git.archived && (
          <span className="inline-flex items-center gap-1 rounded-full border border-danger bg-hover-soft px-2 py-0.5 font-medium text-heading">
            <Archive size={ICON_SIZE.sm} aria-hidden="true" />
            Archived
          </span>
        )}
        {git.language && (
          <span className="inline-flex items-center gap-1 rounded-full border border-menu-border bg-hover-soft px-2 py-0.5 font-medium text-label">
            <Code2 size={ICON_SIZE.sm} aria-hidden="true" />
            {git.language}
          </span>
        )}
      </div>

      {topics.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {topics.map(topic => (
            <span key={topic} className="rounded-ui-sm border border-menu-border bg-hover-soft px-1.5 py-0.5 text-ui-2xs text-label">
              {topic}
            </span>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-ui-sm border border-menu-border bg-hover-soft px-2.5 py-2 text-ui-xs">
        <span className="inline-flex items-center gap-1 font-medium text-heading" title="Stars">
          <Star size={ICON_SIZE.sm} aria-hidden="true" />
          {git.starCount ?? 0}
        </span>
        {git.forkCount !== undefined && (
          <span className="inline-flex items-center gap-1 text-label" title="Forks">
            <GitFork size={ICON_SIZE.sm} aria-hidden="true" />
            {git.forkCount}
          </span>
        )}
        {git.openIssuesCount !== undefined && (
          <span className="inline-flex items-center gap-1 text-label" title="Open issues">
            <CircleDot size={ICON_SIZE.sm} aria-hidden="true" />
            {git.openIssuesCount}
          </span>
        )}
        {git.defaultBranch && (
          <span className="inline-flex items-center gap-1 text-muted" title="Default branch">
            <GitBranch size={ICON_SIZE.sm} aria-hidden="true" />
            {git.defaultBranch}
          </span>
        )}
        {git.license && (
          <span className="inline-flex items-center gap-1 text-muted" title="License">
            <Scale size={ICON_SIZE.sm} aria-hidden="true" />
            {git.license}
          </span>
        )}
      </div>
    </>
  );
}

function GitResourceSummary({ git, summary, canExpand, expanded, onToggle }: { git: GitCardData; summary: string; canExpand: boolean; expanded: boolean; onToggle: () => void }) {
  return (
    <div className="space-y-1.5">
      {summary && (expanded ? (
        <div
          className="max-h-48 overflow-y-auto whitespace-pre-wrap break-words rounded-ui-sm border border-menu-border bg-hover-soft p-2.5 text-ui-xs leading-relaxed text-label"
          onPointerDown={event => event.stopPropagation()}
          onWheel={event => event.stopPropagation()}
        >
          {git.description}
        </div>
      ) : (
        <p className="line-clamp-2 break-words text-ui-xs leading-relaxed text-muted">{summary}</p>
      ))}
      {canExpand && (
        <button
          type="button"
          className="inline-flex items-center gap-1 text-ui-2xs font-medium text-muted hover:text-heading"
          onPointerDown={event => event.stopPropagation()}
          onDoubleClick={event => event.stopPropagation()}
          onClick={event => { event.stopPropagation(); onToggle(); }}
        >
          {expanded ? <ChevronUp size={ICON_SIZE.sm} aria-hidden="true" /> : <ChevronDown size={ICON_SIZE.sm} aria-hidden="true" />}
          {expanded ? 'Hide details' : 'Show details'}
        </button>
      )}
    </div>
  );
}

function GitResourcePeople({ git }: { git: GitCardData }) {
  if (!git.author && git.commentCount === undefined && git.assignees.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-ui-sm border border-menu-border bg-hover-soft px-2.5 py-1.5 text-ui-xs">
      {git.author && (
        <span className="inline-flex items-center gap-1 break-words text-label" title="Author">
          <User size={ICON_SIZE.sm} aria-hidden="true" />
          {git.author}
        </span>
      )}
      {git.commentCount !== undefined && (
        <span className="inline-flex items-center gap-1 text-muted" title="Comments">
          <MessageSquare size={ICON_SIZE.sm} aria-hidden="true" />
          {git.commentCount}
        </span>
      )}
      {git.assignees.length > 0 && (
        <span className="inline-flex items-center gap-1 break-words text-muted" title="Assignees">
          <Users size={ICON_SIZE.sm} aria-hidden="true" />
          {git.assignees.join(', ')}
        </span>
      )}
    </div>
  );
}

export function GitCardPreview({ git, url, onRefresh }: GitCardPreviewProps) {
  const renderGitDetails = () => (
    isRepo ? <GitRepositoryDetails git={git} topics={topics} /> : (
      <>
        {(git.kind === 'pull_request' || git.kind === 'branch' || git.kind === 'commit') && <GitResourceBadges git={git} showState={false} />}
        {(summary || canExpand) && <GitResourceSummary git={git} summary={summary} canExpand={canExpand} expanded={expanded} onToggle={() => setExpanded(current => !current)} />}

        {git.labels.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {git.labels.map((label, index) => (
              <span key={index} className="max-w-full break-words rounded-full border bg-hover-soft px-2 py-0.5 text-ui-2xs font-medium text-heading"
                style={{ borderColor: `#${label.color}` }}>
                {label.name}
              </span>
            ))}
          </div>
        )}

        <GitResourcePeople git={git} />
      </>
    )
  );
  const renderGitActions = () => (
    (updatedLabel || onRefresh) && (
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-t border-menu-border pt-2"
        onPointerDown={event => event.stopPropagation()}
        onDoubleClick={event => event.stopPropagation()}
      >
        <span className="text-ui-2xs text-muted">
          {updatedLabel ? `Updated ${updatedLabel}` : ''}
        </span>
        {onRefresh && (
          <div className="flex items-center gap-1">
            {git.kind === 'issue' && (
              <Button type="button" variant="ghost" size="small" disabled={action !== null}
                onClick={event => { event.stopPropagation(); void performAction(nextState); }}>
                {nextState === 'open'
                  ? <RotateCcw size={ICON_SIZE.sm} aria-hidden="true" />
                  : <CheckCircle2 size={ICON_SIZE.sm} aria-hidden="true" />}
                {nextState === 'open' ? (action === 'open' ? 'Reopening…' : 'Reopen') : (action === 'closed' ? 'Closing…' : 'Close')}
              </Button>
            )}
            <Button type="button" variant="ghost" size="small" disabled={action !== null}
              title="Refresh from GitHub"
              onClick={event => { event.stopPropagation(); void performAction('refresh'); }}>
              <RefreshCw size={ICON_SIZE.sm} className={action === 'refresh' ? 'animate-spin' : undefined} aria-hidden="true" />
              {action === 'refresh' ? 'Refreshing…' : 'Refresh'}
            </Button>
          </div>
        )}
      </div>
    )
  );

  const [action, setAction] = useState<'refresh' | 'open' | 'closed' | 'comment' | null>(null);
  const [expanded, setExpanded] = useState(false);
  const nextState = git.state === 'closed' ? 'open' : 'closed';
  const [error, setError] = useState('');
  const [comment, setComment] = useState('');
  const [commentPosted, setCommentPosted] = useState(false);
  const canComment = Boolean(onRefresh && (git.kind === 'issue' || git.kind === 'pull_request'));
  const request = useRef<AbortController | null>(null);

  useEffect(() => () => request.current?.abort(), []);

  useEffect(() => {
    if (!commentPosted) return;
    const timer = window.setTimeout(() => setCommentPosted(false), 3000);
    return () => window.clearTimeout(timer);
  }, [commentPosted]);

  const performAction = async (nextAction: 'refresh' | 'open' | 'closed' | 'comment') => {
    if (!onRefresh || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setAction(nextAction);
    setError('');
    try {
      const options = { signal: controller.signal };
      if (nextAction === 'comment') {
        setCommentPosted(false);
        await api.post(githubCommentsPath, { owner: git.owner, repo: git.repo, number: git.number, body: comment.trim() }, options);
        if (!controller.signal.aborted) {
          setComment('');
          setCommentPosted(true);
          onRefresh({ ...git, commentCount: (git.commentCount ?? 0) + 1 });
        }
        return;
      }
      const fresh = nextAction === 'refresh'
        ? normalizeLinkPreviewResult(await api.post(resolveGitIntegrationPath, { url }, options)).git
        : await api.patch(githubIssueStatePath, { owner: git.owner, repo: git.repo, number: git.number, state: nextAction }, options);
      if (!isValidGitCardData(fresh)) throw new Error('GitHub did not return card details.');
      if (!controller.signal.aborted) onRefresh(fresh);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not update GitHub details.');
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setAction(null);
    }
  };

  const updatedLabel = formatRelativeTime(git.updatedAt);
  const isRepo = git.kind === 'repository';
  const topics = git.topics ?? [];
  const summary = isRepo ? '' : cleanMarkdownSnippet(git.description);
  const canExpand = canComment || (!isRepo && Boolean(summary) && (git.description.length > 140 || git.description.includes('\n')));

  return (
    <div className="space-y-2.5 text-ui-xs text-label">
      {renderGitDetails()}

      {renderGitActions()}
      {expanded && canComment && (
        <form className="flex items-center gap-1" onPointerDown={event => event.stopPropagation()}
          onDoubleClick={event => event.stopPropagation()} onSubmit={event => {
            event.preventDefault();
            event.stopPropagation();
            if (comment.trim()) void performAction('comment');
          }}>
          <Input className="min-w-0 flex-1 text-ui-xs" aria-label="GitHub comment" placeholder="Write a comment"
            maxLength={2048} value={comment} disabled={action === 'comment'} onChange={event => setComment(event.target.value)} />
          <Button type="submit" size="small" disabled={action !== null || !comment.trim()}>Comment</Button>
        </form>
      )}
      {commentPosted && <p role="status" className="text-ui-xs text-muted">Comment posted.</p>}
      {error && <p role="alert" className="break-words text-danger">{error}</p>}
    </div>
  );
}
