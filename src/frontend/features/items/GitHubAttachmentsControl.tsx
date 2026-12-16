import { useNoteToolbarPopup } from '../notes/noteToolbarPopups';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button, Input } from '@the-open-board-foundation/milaboard-design/react';
import { GitBranch } from 'lucide-react';
import { githubBoardRepoPath, githubBranchesPath, githubCommitsPath, githubIssueStatePath, githubIssuesPath, githubItemsPath, resolveGitIntegrationPath } from '../../../shared/api/routes';
import { GIT_OWNER_PATTERN, GIT_REPO_PATTERN, isValidGitAttachments, isValidGitCardData } from '../../../shared/domain/gitCard';
import type { GitAttachment, GitHubLinkPreview } from '../../../shared/domain/gitCard';
import { createId } from '../../../shared/id';
import SidebarActionControl from '../../components/SidebarActionControl';
import { ContextMenuRow } from '../../components/ContextMenuPrimitives';
import { useAnchoredPopupPosition } from '../../hooks/useAnchoredPopupPosition';
import { api } from '../../lib/api';
import { ICON_SIZE } from '../../lib/uiScale';
import { GitResourceBadges } from './GitAttachmentBadges';

const sources = { items: githubItemsPath, branches: githubBranchesPath, commits: githubCommitsPath };
const fieldClass = 'w-full rounded-ui-sm border border-menu-border bg-menu-input px-2 py-1 text-ui-sm';
const tabs = { attached: 'Attached', attach: 'Attach', issue: 'Create Issue from Card' } as const;

export type GitHubAttachmentsControlProps = {
  boardId: string;
  canEdit: boolean;
  disabled?: boolean;
  attachments: GitAttachment[];
  draft: () => { title: string; body: string };
  onIssueAttachmentFailed?: (notice: { message: string; url: string }) => void;
  onUpdate: (update: (current: GitAttachment[]) => GitAttachment[]) => boolean;
};

function parseRepo(value: string) {
  const [owner, repo, extra] = value.trim().split('/');
  return extra === undefined && owner && repo && GIT_OWNER_PATTERN.test(owner) && GIT_REPO_PATTERN.test(repo)
    ? { owner, repo } : null;
}

function sameUrl(first: string, second: string) {
  const parts = (value: string) => {
    const [, owner, repo, ...path] = new URL(value).pathname.replace(/\/+$/, '').split('/');
    return [owner?.toLowerCase(), repo?.toLowerCase(), ...path].join('/');
  };
  return parts(first) === parts(second);
}

export default function GitHubAttachmentsControl({ menu = false, ...props }: GitHubAttachmentsControlProps & { menu?: boolean }) {
  const [open, setOpen] = useState(false);
  const { open: claimPopup, close: releasePopup } = useNoteToolbarPopup();
  const close = useCallback(() => {
    setOpen(false);
    releasePopup();
  }, [releasePopup]);
  const anchor = useRef<HTMLDivElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const visible = open && !props.disabled;
  useAnchoredPopupPosition(visible, anchor, popup);
  useEffect(() => {
    if (!visible) return;
    const trigger = menu ? anchor.current?.querySelector('button') : document.activeElement;
    popup.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
    const onPointer = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || anchor.current?.contains(event.target) || popup.current?.contains(event.target)) return;
      close();
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onPointer, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onPointer, true);
    };
  }, [close, menu, visible]);

  const label = props.attachments.length ? `GitHub (${props.attachments.length})` : 'GitHub';
  const toggle = () => {
    if (open) close();
    else if (claimPopup(close)) setOpen(true);
  };
  return <div ref={anchor} className="w-full">
    {menu ? <ContextMenuRow aria-haspopup="dialog" aria-expanded={visible} disabled={props.disabled} onClick={toggle}>
      <GitBranch size={ICON_SIZE.md} aria-hidden="true" />{label}
    </ContextMenuRow> : <SidebarActionControl label={label}
      Icon={GitBranch} active={visible} disabled={props.disabled} onToggle={toggle} />}
    {visible && createPortal(<div ref={popup} tabIndex={-1} data-note-toolbar role="dialog" aria-label="GitHub attachments"
      className="fixed z-sidebar-popup max-h-[calc(100dvh-16px)] w-112 max-w-[calc(100vw-16px)] select-text overflow-y-auto overscroll-contain rounded-ui-md bg-menu p-4 text-menu-text shadow-xl outline-none"
      onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}
      onDoubleClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
      <AttachmentPanel {...props} />
    </div>, document.body)}
  </div>;
}

function attachmentSearchKey(canEdit: boolean, tab: keyof typeof tabs, source: keyof typeof sources | 'url', repo: ReturnType<typeof parseRepo>, query: string) {
  return canEdit && tab === 'attach' && source !== 'url' && repo
    ? `${sources[source]}?${new URLSearchParams({ ...repo, query: query.trim(), ...(source === 'items' ? { state: 'all' } : {}) })}`
    : null;
}

function resolveAttachmentError(actionError: string, result: { error: string } | null) {
  return actionError || result?.error;
}

function AttachmentPanel({ boardId, canEdit, attachments, draft, onUpdate, onIssueAttachmentFailed }: GitHubAttachmentsControlProps) {
  const [tab, setTab] = useState<keyof typeof tabs>('attached');
  const [source, setSource] = useState<keyof typeof sources | 'url'>('items');
  const [repository, setRepository] = useState('');
  const [query, setQuery] = useState('');
  const [url, setUrl] = useState('');
  const [issueDraft, setIssueDraft] = useState<{ title: string; body: string } | null>(null);
  const { title, body } = issueDraft ?? { title: '', body: '' };
  const [fetched, setFetched] = useState<{ key: string; items: GitHubLinkPreview[]; error: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [actionError, setError] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);
  const full = attachments.length >= 10;
  const repo = parseRepo(repository);
  const requestKey = attachmentSearchKey(canEdit, tab, source, repo, query);
  const currentResult = fetched?.key === requestKey ? fetched : null;
  const results = currentResult?.items ?? [];
  const loading = requestKey !== null && currentResult === null;
  const error = resolveAttachmentError(actionError, currentResult);

  useEffect(() => {
    if (!canEdit) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ boardId });
    api.get(`${githubBoardRepoPath}?${params}`, { signal: controller.signal }).then(({ repo }) => {
      if (repo && !controller.signal.aborted) setRepository(current => current || `${repo.owner}/${repo.repo}`);
    }).catch(() => {
      // The repository field also accepts a manually entered repository.
    });
    return () => controller.abort();
  }, [boardId, canEdit]);

  useEffect(() => {
    if (!requestKey) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const result = await api.get(requestKey, { signal: controller.signal });
        if (!controller.signal.aborted) setFetched({ key: requestKey, items: result.items, error: '' });
      } catch (cause) {
        if (!controller.signal.aborted) setFetched({
          key: requestKey, items: [], error: cause instanceof Error ? cause.message : 'Could not load GitHub resources.'
        });
      }
    }, 350);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [requestKey]);

  const run = useCallback(async (action: () => void | Promise<void>) => {
    if (!canEdit || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The GitHub action failed.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }, [canEdit]);

  const update = (change: (current: GitAttachment[]) => GitAttachment[]) => {
    if (!onUpdate(change)) throw new Error('This card is unavailable.');
  };

  const attachmentFrom = (preview: GitHubLinkPreview, id = createId()): GitAttachment => {
    const attachment = { id, url: preview?.url, git: preview?.git };
    if (!isValidGitAttachments([attachment])) throw new Error('GitHub did not return valid resource details.');
    return attachment;
  };

  const attach = (preview: GitHubLinkPreview) => {
    const attachment = attachmentFrom(preview);
    if (full || attachments.some(existing => sameUrl(existing.url, attachment.url))) {
      throw new Error(full ? 'This card has 10 attachments.' : 'This URL is already attached.');
    }
    update(current => current.length >= 10 || current.some(existing => sameUrl(existing.url, attachment.url))
      ? current : [...current, attachment]);
    setTab('attached');
  };

  const activeTab = canEdit ? tab : 'attached';
  const renderAttached = () => (
    <>
      {attachments.length === 0 && <p className="text-ui-sm text-menu-muted">No GitHub attachments.</p>}
      <ul className="flex flex-col gap-2">
        {attachments.map(({ id, url, git }) => <li key={id} className="flex flex-col gap-1 border-b border-menu-border pb-2">
          <p className="break-words text-ui-sm font-medium">{git.title}</p>
          <p className="break-words text-ui-xs text-menu-muted">{git.owner}/{git.repo}{git.number ? ` #${git.number}` : ''}</p>
          <GitResourceBadges git={git} />
          <div className="flex flex-wrap items-center gap-2">
            {canEdit && <Button type="button" variant="ghost" size="small" disabled={busy} onClick={() => void run(async () => {
              const fresh = attachmentFrom(await api.post(resolveGitIntegrationPath, { url }), id);
              update(current => current.map(existing => existing.id === id ? { ...existing, git: fresh.git } : existing));
            })}>Refresh</Button>}
            {canEdit && git.kind === 'issue' && <Button type="button" variant="ghost" size="small" disabled={busy}
              onClick={() => void run(async () => {
                const state = git.state === 'closed' ? 'open' : 'closed';
                const fresh = await api.patch(githubIssueStatePath, { owner: git.owner, repo: git.repo, number: git.number, state });
                if (!isValidGitCardData(fresh)) throw new Error('GitHub did not return valid issue details.');
                update(current => current.map(existing => existing.id === id ? { ...existing, git: fresh } : existing));
              })}>{git.state === 'closed' ? 'Reopen' : 'Close'}</Button>}
            <a href={url} target="_blank" rel="noreferrer" className="text-ui-xs underline">Open</a>
            {canEdit && <Button type="button" variant="ghost" size="small" disabled={busy}
              onClick={() => void run(() => update(current => current.filter(existing => existing.id !== id)))}>Remove</Button>}
          </div>
        </li>)}
      </ul>
    </>
  );

  const submitIssue = (event: import('react').FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!repo || full) return;
    void run(async () => {
      const preview: GitHubLinkPreview = await api.post(githubIssuesPath, { ...repo, title, body });
      try {
        attach(preview);
        setIssueDraft(null);
      } catch {
        const message = `Created issue #${preview.git.number} on GitHub. It could not be attached to this card.`;
        onIssueAttachmentFailed?.({ message, url: preview.url });
        throw new Error(message);
      }
    });
  };

  const submitUrl = (event: import('react').FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!full) void run(async () => attach(await api.post(resolveGitIntegrationPath, { url: url.trim() })));
  };

  const renderLinkForm = () => (
    activeTab === 'issue' ? <form className="flex flex-col gap-2" onSubmit={submitIssue}>
        <label className="text-ui-sm">Title
          <Input required maxLength={256} className={fieldClass} value={title} onChange={event => setIssueDraft({ title: event.target.value, body })} />
        </label>
        <label className="text-ui-sm">Description
          <textarea maxLength={2048} rows={5} className={fieldClass} value={body} onChange={event => setIssueDraft({ title, body: event.target.value })} />
        </label>
        <Button type="submit" size="small" disabled={busy || full || !repo || !title.trim()}>Create &amp; attach</Button>
      </form> : source === 'url' ? <form className="flex flex-col gap-2" onSubmit={submitUrl}>
        <label className="text-ui-sm">GitHub URL
          <Input type="url" required maxLength={4096} className={fieldClass} value={url} onChange={event => setUrl(event.target.value)} />
        </label>
        <Button type="submit" size="small" disabled={busy || full}>Attach</Button>
      </form> : null
  );

  const renderAttachForm = () => (
    <>
      {full && <p className="text-ui-xs text-menu-muted">This card has 10 attachments.</p>}
      {activeTab === 'attach' && <select aria-label="GitHub resource type" className={fieldClass} value={source}
        onChange={event => { setSource(event.target.value as typeof source); setError(''); }}>
        <option value="items">PRs &amp; Issues</option><option value="branches">Branches</option>
        <option value="commits">Commits</option><option value="url">Paste URL</option>
      </select>}
      {(activeTab === 'issue' || source !== 'url') && <label className="text-ui-sm">Repository
        <Input placeholder="owner/repo" maxLength={140} className={fieldClass} value={repository}
          onChange={event => { setRepository(event.target.value); setError(''); }} />
      </label>}
      {renderLinkForm() || (repo && activeTab !== 'issue' && source !== 'url' && <>
        <Input aria-label="Search GitHub resources" placeholder="Search" maxLength={256} className={fieldClass}
          value={query} onChange={event => { setQuery(event.target.value); setError(''); }} />
        {loading && <p role="status" className="text-ui-xs text-menu-muted">Loading GitHub resources…</p>}
        {!loading && !error && results.length === 0 && <p className="text-ui-xs text-menu-muted">No matching resources.</p>}
        <ul className="flex flex-col gap-2">
          {results.map(preview => {
            const attached = attachments.some(existing => sameUrl(existing.url, preview.url));
            return <li key={preview.url} className="flex items-start gap-2 border-b border-menu-border pb-2">
              <div className="min-w-0 flex-1">
                <p className="break-words text-ui-sm">{preview.git.number ? `#${preview.git.number} ` : ''}{preview.git.title}</p>
                <GitResourceBadges git={preview.git} />
              </div>
              <Button type="button" variant="ghost" size="small" disabled={busy || full || attached}
                onClick={() => void run(async () => {
                  const resolved = source === 'commits' || preview.git.kind === 'issue' ? preview
                    : await api.post(resolveGitIntegrationPath, { url: preview.url });
                  attach(resolved);
                })}>{attached ? 'Attached' : 'Attach'}</Button>
            </li>;
          })}
        </ul>
      </>)}
    </>
  );

  return <div className="flex flex-col gap-3">
    {canEdit && <div className="flex flex-wrap gap-1" aria-label="GitHub options" role="group">
      {(Object.keys(tabs) as (keyof typeof tabs)[]).map(id => <Button key={id} type="button" variant="ghost" size="small"
        aria-pressed={activeTab === id} className={activeTab === id ? 'bg-menu-hover' : undefined}
        onClick={() => {
          if (id === 'issue' && !issueDraft) setIssueDraft(draft());
          setTab(id);
          setError('');
        }}>{tabs[id]}</Button>)}
    </div>}
    {canEdit && <Button type="button" variant="ghost" size="small" className="self-start" disabled={busy || copied}
      onClick={() => void run(async () => {
        const slug = draft().title.normalize('NFKD').replace(/\p{Mark}/gu, '').toLowerCase()
          .replace(/[^a-z0-9]+/g, '-').slice(0, 80).replace(/^-|-$/g, '') || 'untitled';
        const issue = attachments.find(({ git }) => git.kind === 'issue')?.git.number;
        await navigator.clipboard.writeText(issue ? `issue-${issue}-${slug}` : `feat/${slug}`);
        setCopied(true);
      })}>{copied ? 'Copied' : 'Copy branch name'}</Button>}
    {activeTab === 'attached' ? renderAttached() : renderAttachForm()}
    {error && <p role="alert" className="break-words text-ui-xs text-danger-text">{error}</p>}
  </div>;
}
