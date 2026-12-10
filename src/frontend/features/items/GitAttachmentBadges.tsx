import { AlertCircle, Check, CheckCircle2, CircleDot, Clock, GitBranch, GitCommitHorizontal, GitPullRequest, X } from 'lucide-react';
import { isValidGitAttachments } from '../../../shared/domain/gitCard';
import type { GitCardData } from '../../../shared/domain/gitCard';
import { ICON_SIZE } from '../../lib/uiScale';

const icons = { pull_request: GitPullRequest, issue: CircleDot, branch: GitBranch, commit: GitCommitHorizontal, repository: GitBranch };
const checkIcons = { success: Check, failure: X, pending: Clock };
const stateLabels = { open: 'Open', closed: 'Closed', merged: 'Merged', draft: 'Draft' };
const checkLabels = { success: 'Checks passing', failure: 'Checks failing', pending: 'Checks pending' };
const reviewLabels = { approved: 'Approved', changes_requested: 'Changes requested', review_required: 'Review required' };
const badgeClass = 'inline-flex max-w-full items-center gap-1 rounded-full border border-menu-border bg-hover-soft px-2 py-0.5 text-ui-2xs text-heading';

export function GitResourceBadges({ git, showState = true }: { git: GitCardData; showState?: boolean }) {
  if (!(showState && git.state) && !(git.headBranch && git.baseBranch)
    && !git.ciStatus && !git.reviewStatus && !git.commitSha && !git.isProtected) return null;
  return <div className="flex flex-wrap gap-1">
    {showState && git.state && <span className={badgeClass}>{stateLabels[git.state]}</span>}
    {git.headBranch && git.baseBranch && <span className={badgeClass} title={`${git.headBranch} → ${git.baseBranch}`}>
      <GitBranch size={ICON_SIZE.sm} className="shrink-0" aria-hidden="true" />
      <span className="truncate">{git.headBranch} → {git.baseBranch}</span>
    </span>}
    {git.ciStatus && <span className={badgeClass}>{checkLabels[git.ciStatus]}</span>}
    {git.reviewStatus && <span className={badgeClass}>{reviewLabels[git.reviewStatus]}</span>}
    {git.commitSha && <span className={badgeClass} title={git.commitSha}>
      <GitCommitHorizontal size={ICON_SIZE.sm} aria-hidden="true" />{git.commitSha.slice(0, 7)}
    </span>}
    {git.isProtected && <span className={badgeClass}>Protected</span>}
  </div>;
}

export default function GitAttachmentBadges({ item }: { item: { data?: { gitAttachments?: unknown } } }) {
  const attachments = item.data?.gitAttachments;
  if (!isValidGitAttachments(attachments) || attachments.length === 0) return null;
  return <div className="mx-4 mb-3 flex flex-wrap gap-1">
    {attachments.slice(0, 3).map(({ id, url, git }) => {
      const Icon = icons[git.kind];
      const CiIcon = git.ciStatus && checkIcons[git.ciStatus];
      const ReviewIcon = git.reviewStatus === 'approved' ? CheckCircle2 : AlertCircle;
      const label = git.number ? `#${git.number}` : git.branchName || git.commitSha?.slice(0, 7) || git.title;
      const title = [git.title, git.state && stateLabels[git.state], git.ciStatus && checkLabels[git.ciStatus],
        git.reviewStatus && reviewLabels[git.reviewStatus]].filter(Boolean).join(' · ');
      return <a key={id} href={url} target="_blank" rel="noreferrer" title={title} aria-label={title}
        className={`${badgeClass} min-w-0 no-underline hover:underline`}
        onPointerDown={event => event.stopPropagation()}
        onClick={event => event.stopPropagation()}
        onDoubleClick={event => event.stopPropagation()}>
        <Icon size={ICON_SIZE.sm} className="shrink-0" aria-hidden="true" />
        <span className="truncate">{label}</span>
        {git.state && <span className="shrink-0">{stateLabels[git.state]}</span>}
        {CiIcon && <CiIcon size={ICON_SIZE.sm} className="shrink-0" aria-hidden="true" />}
        {git.reviewStatus && <ReviewIcon size={ICON_SIZE.sm} className="shrink-0" aria-hidden="true" />}
      </a>;
    })}
    {attachments.length > 3 && <span className={badgeClass} aria-label={`${attachments.length - 3} more GitHub attachments`}>+{attachments.length - 3}</span>}
  </div>;
}
