import { useEffect, useRef, useState } from 'react';
import { Button, Input } from '@the-open-board-foundation/milaboard-design/react';
import { CircleDot, GitPullRequest } from 'lucide-react';
import { githubBoardRepoPath, githubIssuesPath, githubItemsPath, githubReposPath, resolveGitIntegrationPath } from '../../shared/api/routes';
import { GIT_OWNER_PATTERN, GIT_REPO_PATTERN, isValidGitCardData } from '../../shared/domain/gitCard';
import type { GitHubItemFilters, GitHubLinkPreview, GitHubRepositorySummary } from '../../shared/domain/gitCard';
import { api } from '../lib/api';
import { ICON_SIZE } from '../lib/uiScale';
import { GitStateBadge } from '../../cards/link/GitCardPreview';

type GitHubPickerProps = {
  left: number;
  top: number;
  boardScope: string;
  boardId: string;
  canEdit: boolean;
  onClose: () => void;
  onAddCard: (preview: GitHubLinkPreview) => boolean;
  onAddColumn: (title: string, previews: GitHubLinkPreview[]) => number;
  onRefreshBoardGitHub?: () => Promise<{ refreshed: number; failed: number }>;
  onOpenIntegrations: () => void;
};

const tabs = [{ id: 'browse', label: 'Browse' }, { id: 'new', label: 'New Issue' }] as const;
const fieldClass = 'rounded-ui-sm border border-menu-border bg-menu-input px-2 py-1 text-ui-sm';
const lastRepositoryByBoard = new Map<string, string>();

function parseRepository(value: string) {
  const [owner, repo, extra] = value.trim().split('/');
  if (!owner || !repo || extra !== undefined || !GIT_OWNER_PATTERN.test(owner) || !GIT_REPO_PATTERN.test(repo)) return null;
  return { owner, repo };
}

export default function GitHubPicker({ left, top, boardScope, boardId, canEdit, onClose, onAddCard, onAddColumn, onRefreshBoardGitHub, onOpenIntegrations }: GitHubPickerProps) {
  const renderBoardDefaultControls = () => (
    canEdit && boardDefault !== null && (repository || boardDefault) && <div className="flex flex-wrap gap-2">
      {repository && repository.toLowerCase() !== boardDefault.toLowerCase() && <Button type="button" variant="ghost" size="small"
        disabled={busy} onClick={() => void runAction(async () => {
          const { repo } = await api.put(githubBoardRepoPath, { boardId, ...parseRepository(repository) });
          setBoardDefault(`${repo.owner}/${repo.repo}`);
        })}>Set board default</Button>}
      {boardDefault && <Button type="button" variant="ghost" size="small" disabled={busy}
        onClick={() => void runAction(async () => {
          await api.put(githubBoardRepoPath, { boardId, owner: '', repo: '' });
          setBoardDefault('');
        })}>Clear default</Button>}
    </div>
  );

  const renderResultStatus = () => (
    <>
      {activeResult?.error && <p role="alert" className="text-ui-xs text-danger-text">{activeResult.error}</p>}
      {repository && !activeResult && <p role="status" className="text-ui-xs text-menu-muted">Loading issues and pull requests…</p>}
      {activeResult && !activeResult.error && visible.length === 0 && <p className="text-ui-xs text-menu-muted">No matching issues or pull requests.</p>}
    </>
  );

  const renderBrowsePanel = () => (
    <>
      {connected === false && <div className="rounded-ui-sm bg-menu-hover px-2 py-1 text-ui-xs text-menu-muted">
        Browse public repositories here. Connect GitHub to browse private repositories and create issues. {integrationButton}
      </div>}
      {repos.length > 0 && <select aria-label="Recent repositories" className={`${fieldClass} w-full`}
        value={repos.some(repo => repo.fullName === repository) ? repository : ''}
        onChange={event => { if (event.target.value) selectRepository(event.target.value); }}>
        <option value="">Recent repositories</option>
        {repos.map(repo => <option key={repo.fullName} value={repo.fullName}>{repo.fullName}</option>)}
      </select>}
      <form className="flex flex-wrap gap-2" onSubmit={event => { event.preventDefault(); selectRepository(repositoryInput); }}>
        <Input required aria-label="Repository" placeholder="owner/repo" maxLength={140} className={`${fieldClass} min-w-32 flex-1`}
          value={repositoryInput} onChange={event => setRepositoryInput(event.target.value)} />
        <Button type="submit" size="small">Browse repository</Button>
      </form>
      {renderBoardDefaultControls()}
      {defaultError && <p role="alert" className="text-ui-xs text-danger-text">{defaultError}</p>}
      <div className="flex flex-wrap gap-2">
        <select aria-label="Kind" value={kind} className={fieldClass}
          onChange={event => setKind(event.target.value as typeof kind)}>
          <option value="all">All</option><option value="issue">Issues</option><option value="pull_request">PRs</option>
        </select>
        <select aria-label="State" value={state} className={fieldClass}
          onChange={event => { setResults(null); setState(event.target.value as typeof state); }}>
          <option value="open">Open</option><option value="closed">Closed</option>
        </select>
        <Input aria-label="Search issues and pull requests" placeholder="Search issues and PRs" maxLength={256}
          value={query} onChange={event => setQuery(event.target.value)} className={`${fieldClass} min-w-32 flex-1`} />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="ghost" size="small" disabled={!repository || busy} onClick={() => void runAction(async () => {
          const preview: GitHubLinkPreview = await api.post(resolveGitIntegrationPath, { url: `https://github.com/${repository}` });
          if (!isValidGitCardData(preview?.git)) throw new Error('GitHub did not return repository details.');
          addCard(preview);
          setFeedback({ message: 'Repository card added.' });
        })}>Add repo card</Button>
        <Button type="button" variant="ghost" size="small" disabled={!importItems.length || busy} onClick={() => void runAction(() => {
          const added = onAddColumn(repository, importItems);
          if (!added) throw new Error('The board is unavailable.');
          setFeedback({ message: added === importItems.length
            ? `Added ${added} cards to a column.`
            : `Added ${added} of ${importItems.length} cards. The column reached its size limit.` });
        })}>Import to column{importItems.length > 0 ? ` (${importItems.length})` : ''}</Button>
      </div>
      {renderResultStatus()}
      <ul className="min-h-12 flex-1 overflow-y-auto overscroll-contain">
        {visible.map(preview => {
          const { git } = preview;
          const Icon = git.kind === 'issue' ? CircleDot : GitPullRequest;
          return <li key={preview.url} className="flex items-start gap-2 border-b border-menu-border py-2">
            <Icon size={ICON_SIZE.sm} className="mt-1 shrink-0" aria-label={git.kind === 'issue' ? 'Issue' : 'Pull request'} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1 text-ui-xs text-menu-muted">
                <span>#{git.number}</span>{git.state && <GitStateBadge state={git.state} />}
              </div>
              <p className="break-words text-ui-sm">{git.title}</p>
              <div className="flex flex-wrap gap-1">
                {git.labels.slice(0, 3).map(label => <span key={label.name}
                  className="max-w-full break-words rounded-ui-sm border border-menu-border px-1 text-ui-xs">{label.name}</span>)}
              </div>
            </div>
            <Button type="button" variant="ghost" size="small" disabled={busy || feedback?.url === preview.url}
              onClick={() => void runAction(() => { addCard(preview); setFeedback({ message: 'Card added.', url: preview.url }); })}>
              {feedback?.url === preview.url ? 'Added' : 'Add'}
            </Button>
          </li>;
        })}
      </ul>
    </>
  );

  const renderCreatePanel = () => {
    if (connected === true) return (
      <form className="flex flex-col gap-3" onSubmit={event => {
        event.preventDefault();
        void runAction(async () => {
          const repo = parseRepository(issueRepo);
          if (!repo) throw new Error('Enter a repository as owner/repo.');
          const preview: GitHubLinkPreview = await api.post(githubIssuesPath, { ...repo, title, body });
          setTitle('');
          setBody('');
          if (!onAddCard(preview)) throw new Error(`Created issue #${preview.git.number} on GitHub. The board is unavailable.`);
          setFeedback({ message: `Created issue #${preview.git.number} and added it to the board.` });
        });
      }}>
        <label className="text-ui-sm">Repository
          <Input required placeholder="owner/repo" maxLength={140} className={`${fieldClass} w-full`} value={issueRepo}
            onChange={event => setIssueRepo(event.target.value)} />
        </label>
        <label className="text-ui-sm">Title
          <Input required maxLength={256} className={`${fieldClass} w-full`} value={title} onChange={event => setTitle(event.target.value)} />
        </label>
        <label className="text-ui-sm">Description
          <textarea rows={4} maxLength={2048} className={`${fieldClass} w-full`} value={body} onChange={event => setBody(event.target.value)} />
        </label>
        <Button type="submit" size="small" disabled={busy || !title.trim()}>Create &amp; add to board</Button>
      </form>
    );
    if (connected === false) return (
      <>
        <p className="text-ui-sm text-menu-muted">Connect GitHub to create issues.</p>
        <div>{integrationButton}</div>
      </>
    );
    return !reposError && <p role="status" className="text-ui-sm text-menu-muted">Checking GitHub connection…</p>;
  };

  const renderActivePanel = () => (
    <div id="github-picker-panel" role="tabpanel" aria-labelledby={`github-tab-${tab}`} className="flex min-h-0 flex-1 flex-col gap-2">
      {reposError && <div className="text-ui-xs text-danger-text"><p role="alert">{reposError}</p>{integrationButton}</div>}
      {tab === 'browse' ? renderBrowsePanel() : renderCreatePanel()}
      {error && <p role="alert" className="text-ui-xs text-danger-text">{error}</p>}
      {feedback && <p role="status" className="text-ui-xs text-menu-muted">{feedback.message}</p>}
    </div>
  );

  const rootRef = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<(typeof tabs)[number]['id']>('browse');
  const [connected, setConnected] = useState<boolean | null>(null);
  const [repos, setRepos] = useState<GitHubRepositorySummary[]>([]);
  const [reposError, setReposError] = useState('');
  const [repositoryInput, setRepositoryInput] = useState(() => lastRepositoryByBoard.get(boardScope) ?? '');
  const [repository, setRepository] = useState(repositoryInput);
  const [boardDefault, setBoardDefault] = useState<string | null>(null);
  const [defaultError, setDefaultError] = useState('');
  const [reload, setReload] = useState(0);
  const [state, setState] = useState<'open' | 'closed'>('open');
  const [kind, setKind] = useState<NonNullable<GitHubItemFilters['kind']>>('all');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<{ key: string; items: GitHubLinkPreview[]; error: string } | null>(null);
  const [issueRepo, setIssueRepo] = useState(repository);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState<{ message: string; url?: string } | null>(null);

  useEffect(() => {
    const trigger = document.activeElement;
    rootRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      onClose();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element) || rootRef.current?.contains(target) || target.closest('[data-github-picker-trigger]')) return;
      onClose();
    };
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [onClose]);

  useEffect(() => {
    const controller = new AbortController();
    api.get(githubReposPath, { signal: controller.signal }).then(result => {
      if (controller.signal.aborted) return;
      setConnected(result.connected);
      setRepos(result.repos);
    }).catch(cause => {
      if (controller.signal.aborted) return;
      setReposError(cause.message);
    });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ boardId });
    api.get(`${githubBoardRepoPath}?${params}`, { signal: controller.signal }).then(({ repo }) => {
      if (controller.signal.aborted) return;
      const value = repo ? `${repo.owner}/${repo.repo}` : '';
      setBoardDefault(value);
      if (value) {
        setRepositoryInput(value);
        setRepository(value);
        setIssueRepo(value);
      }
    }).catch(cause => {
      if (!controller.signal.aborted) setDefaultError(cause.message);
    });
    return () => controller.abort();
  }, [boardId]);

  const resultKey = JSON.stringify([repository, state, reload]);
  useEffect(() => {
    const repo = parseRepository(repository);
    if (!repo) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ ...repo, state });
    api.get(`${githubItemsPath}?${params}`, { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) setResults({ key: resultKey, items: result.items, error: '' });
    }).catch(cause => {
      if (!controller.signal.aborted) setResults({ key: resultKey, items: [], error: cause.message });
    });
    return () => controller.abort();
  }, [repository, resultKey, state]);

  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(null), 3000);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  const selectRepository = (value: string) => {
    const repo = parseRepository(value);
    if (!repo) {
      setError('Enter a repository as owner/repo.');
      return;
    }
    const selected = `${repo.owner}/${repo.repo}`;
    setError('');
    setResults(null);
    setReload(current => current + 1);
    setRepositoryInput(selected);
    setRepository(selected);
    setIssueRepo(selected);
    lastRepositoryByBoard.set(boardScope, selected);
  };

  const addCard = (preview: GitHubLinkPreview) => {
    if (!onAddCard(preview)) throw new Error('The board is unavailable.');
  };

  const runAction = async (action: () => void | Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The GitHub action failed.');
    } finally {
      setBusy(false);
    }
  };

  const activeResult = results?.key === resultKey ? results : null;
  const term = query.trim().toLowerCase();
  const visible = (activeResult?.items ?? []).filter(({ git }) =>
    (kind === 'all' || kind === git.kind)
    && [git.title, git.description, `#${git.number}`].some(value => value.toLowerCase().includes(term)));
  const importItems = visible.slice(0, 25);
  const integrationButton = <Button type="button" variant="ghost" size="small" onClick={onOpenIntegrations}>Open Integrations</Button>;

  return (
    <div ref={rootRef} role="dialog" aria-label="GitHub" tabIndex={-1}
      className="fixed z-sidebar-popup flex w-112 max-w-[calc(100vw-16px)] flex-col overflow-y-auto rounded-ui-md bg-menu p-4 text-menu-text shadow-xl outline-none"
      style={{ left, top, height: 'min(calc(510px * var(--mila-ui-scale)), calc(100dvh - 16px))',
        maxWidth: `calc(100vw - ${left + 8}px)`, boxShadow: '0 14px 32px var(--mila-more-shadow)' }}>
      {canEdit && onRefreshBoardGitHub && (
        <Button type="button" variant="ghost" size="small" className="mb-2 self-start" disabled={busy}
          onClick={() => void runAction(async () => {
            const { refreshed, failed } = await onRefreshBoardGitHub();
            const count = `Refreshed ${refreshed} GitHub ${refreshed === 1 ? 'item' : 'items'}.`;
            setFeedback({ message: failed ? `${count} ${failed} failed.` : count });
          })}>Refresh board cards</Button>
      )}
      <div role="tablist" aria-label="GitHub" className="mb-3 flex gap-1" onKeyDown={event => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        const next = event.key === 'Home' ? 'browse' : event.key === 'End' ? 'new' : tab === 'browse' ? 'new' : 'browse';
        setTab(next);
        setError('');
        rootRef.current?.querySelector<HTMLButtonElement>(`#github-tab-${next}`)?.focus();
      }}>
        {tabs.map(item => <Button key={item.id} type="button" role="tab" aria-selected={tab === item.id}
          tabIndex={tab === item.id ? 0 : -1} aria-controls="github-picker-panel" id={`github-tab-${item.id}`} variant="ghost" size="small"
          className={tab === item.id ? 'bg-menu-hover' : undefined}
          onClick={() => { setTab(item.id); setError(''); }}>{item.label}</Button>)}
      </div>
      {renderActivePanel()}
    </div>
  );
}
