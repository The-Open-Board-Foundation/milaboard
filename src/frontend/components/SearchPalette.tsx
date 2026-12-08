import { Button, Input, Select } from '@the-open-board-foundation/milaboard-design/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, FileText, MessageSquare, Search, SquareStack, Users, X } from 'lucide-react';
import { getBoardIcon } from '../lib/boardOptions';
import { DEFAULT_BOARD_COLOR } from '../../shared/domain/containerContent';
import { formatContentCounts } from '../../shared/domain/contentCounts';
import { useWorkspaceSearch } from '../features/search/useWorkspaceSearch';
import { useWorkspacePeople } from '../features/search/useWorkspacePeople';
import { ICON_SIZE, uiPx } from '../lib/uiScale';

const icons: Record<string, any> = { note: FileText, column: SquareStack, comment: MessageSquare };
const getSearchRowIdentity: any = (row: any) => row?.match
  ? `${row.group.namespace}:${row.group.boardId}:match:${row.match.itemId ?? ''}:${row.match.containerId ?? ''}:${row.match.type ?? ''}`
  : row?.group ? `${row.group.namespace}:${row.group.boardId}:board` : null;

// Offsets from the search button.
const SEARCH_PANEL_GAP_BELOW = 3;
const SEARCH_PANEL_INSET_RIGHT = 6;

function useSearchPosition(open: any, triggerRef: any, panelRef: any) {
  useEffect(() => {
    if (!open || !panelRef.current) return undefined;
    const update = () => {
      const panel = panelRef.current;
      if (!panel) return;
      const scale = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--mila-ui-scale')) || 1;
      const width = Math.min(400 * scale, Math.max(0, window.innerWidth - 16));
      const trigger = triggerRef?.current?.getBoundingClientRect();
      const left = trigger
        ? Math.max(8, Math.min(trigger.right - SEARCH_PANEL_INSET_RIGHT - width, window.innerWidth - width - 8))
        : Math.max(8, window.innerWidth - width - 8);
      const panelHeight = panel.getBoundingClientRect().height;
      const proposedTop = trigger ? trigger.bottom + SEARCH_PANEL_GAP_BELOW : 47;
      const top = Math.min(proposedTop, window.innerHeight - panelHeight - 8);
      panel.style.width = `${width}px`;
      panel.style.left = `${left}px`;
      panel.style.top = `${Math.max(8, top)}px`;
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(panelRef.current);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [open, panelRef, triggerRef]);
}

function SearchPaletteSession({
  onClose,
  onChoose,
  actorKey,
  triggerRef,
  initialQuery = '',
  initialLabelId = null,
  onLabelFilterCleared,
  optimisticBoard
}: any) {
  const [query, setQuery] = useState(initialQuery);
  const [labelId, setLabelId] = useState(initialLabelId);
  const [sort, setSort] = useState('viewed');
  const [activeRowIdentity, setActiveRowIdentity] = useState(null);
  const [hasKeyboardFocus, setHasKeyboardFocus] = useState(false);
  const [sharedWith, setSharedWith] = useState<any>(null);
  const [isPeopleOpen, setIsPeopleOpen] = useState(false);
  const [peopleQuery, setPeopleQuery] = useState('');
  const inputRef = useRef<any>(null);
  const panelRef = useRef<any>(null);
  const resultsRef = useRef<any>(null);
  const peopleInputRef = useRef<any>(null);
  const peopleTriggerRef = useRef<any>(null);
  const { people, loading: peopleLoading, error: peopleError, hasMore: morePeopleAvailable } = useWorkspacePeople({ actorKey, query: peopleQuery, enabled: isPeopleOpen });
  const {
    groups,
    totalMatches,
    totalBoards,
    loading,
    loadingMore,
    error,
    hasMore,
    loadMore,
    queryError,
    getMatchState,
    loadMoreMatches
  } = useWorkspaceSearch({ actorKey, query, sort, sharedWith: sharedWith?.userId, optimisticBoard, labelId });
  const isLoading = loading && !queryError;
  const searchError = queryError || error;

  const selectableRows = useMemo(() => groups.flatMap((group: any) => [
    { group, match: null },
    ...(group.matches || []).map((match: any) => ({ group, match }))
  ]), [groups]);
  const activeRowIndex = activeRowIdentity
    ? selectableRows.findIndex((row: any) => getSearchRowIdentity(row) === activeRowIdentity)
    : -1;
  const activeRowIsPresent = activeRowIndex >= 0;
  const selectedIndex = activeRowIsPresent ? activeRowIndex : 0;
  const keyboardFocusedRow = hasKeyboardFocus && activeRowIsPresent;

  useSearchPosition(true, triggerRef, panelRef);

  const closeSearch = useCallback((restoreFocus = false) => {
    onClose?.();
    if (restoreFocus) requestAnimationFrame(() => triggerRef?.current?.focus({ preventScroll: true }));
  }, [onClose, triggerRef]);
  const focusSearchInput = useCallback(() => {
    requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
  }, []);

  useEffect(() => {
    inputRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (isPeopleOpen) peopleInputRef.current?.focus({ preventScroll: true });
  }, [isPeopleOpen]);

  useEffect(() => {
    const activeRow = resultsRef.current?.querySelector(`[id="search-result-${selectedIndex}"]`);
    activeRow?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex, selectableRows.length]);

  useEffect(() => {
    const onPointerDown = (event: any) => {
      if (panelRef.current?.contains(event.target) || triggerRef?.current?.contains(event.target)) return;
      closeSearch();
    };
    const onKeyDown = (event: any) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      if (event.target?.closest?.('[data-search-people-picker]')) {
        setIsPeopleOpen(false);
        requestAnimationFrame(() => peopleTriggerRef.current?.focus({ preventScroll: true }));
        return;
      }
      closeSearch(true);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [closeSearch, triggerRef]);

  const choose = useCallback((group: any, match: any) => {
    onChoose?.(group, match, query.trim(), labelId);
  }, [labelId, onChoose, query]);

  const updateActiveIndex = (direction: any) => {
    if (!selectableRows.length) return;
    if (!keyboardFocusedRow) {
      if (direction < 0) return;
      setActiveRowIdentity(getSearchRowIdentity(selectableRows[selectedIndex]));
      setHasKeyboardFocus(true);
      return;
    }
    const nextIndex = Math.max(0, Math.min(selectedIndex + direction, selectableRows.length - 1));
    setActiveRowIdentity(getSearchRowIdentity(selectableRows[nextIndex]));
  };
  const chooseActive = () => {
    if (!keyboardFocusedRow) return;
    const selected = selectableRows[selectedIndex];
    if (selected) choose(selected.group, selected.match);
  };
  const focusSearchRow = (index: any) => {
    const row = selectableRows[index];
    if (!row) return;
    setActiveRowIdentity(getSearchRowIdentity(row));
    setHasKeyboardFocus(true);
  };

  return createPortal(
    <div className="fixed z-modal" onPointerDown={event => event.stopPropagation()}>
      <section
        ref={panelRef}
        role="dialog"
        aria-label="Search all boards"
        className="mila-popover-enter fixed flex max-h-[min(calc(600px*var(--mila-ui-scale)),calc(100vh-16px))] flex-col overflow-hidden rounded-ui-xl"
        style={{ top: 47, right: 8, backgroundColor: 'var(--mila-ctx-bg)', color: 'var(--mila-ctx-text)', boxShadow: 'var(--mila-ctx-shadow)' }}
        onKeyDown={event => {
          const target = event.target;
          if (target instanceof Element && (target.closest('[data-search-people-picker]') || target.tagName === 'SELECT')) return;
          if (event.key === 'ArrowDown') { event.preventDefault(); updateActiveIndex(1); }
          if (event.key === 'ArrowUp') { event.preventDefault(); updateActiveIndex(-1); }
        }}
      >
        <div className="relative shrink-0" style={{ padding: `${uiPx(16)} ${uiPx(16)} 0` }}>
          <Search size={ICON_SIZE.md} aria-hidden="true" className="pointer-events-none absolute" style={{ right: uiPx(26), top: uiPx(30), color: 'var(--mila-text-muted)' }} />
          <Input
            ref={inputRef}
            role="combobox"
            aria-label="Search all boards"
            aria-expanded="true"
            aria-controls="search-results"
            aria-activedescendant={keyboardFocusedRow ? `search-result-${selectedIndex}` : undefined}
            value={query}
            onChange={event => {
              setQuery(event.target.value);
              if (labelId) onLabelFilterCleared?.();
              setLabelId(null);
              setActiveRowIdentity(null);
              setHasKeyboardFocus(false);
            }}
            onKeyDown={event => {
              if (event.key === 'ArrowDown') { event.preventDefault(); event.stopPropagation(); updateActiveIndex(1); }
              if (event.key === 'ArrowUp') { event.preventDefault(); event.stopPropagation(); updateActiveIndex(-1); }
              if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); chooseActive(); }
            }}
            className="block w-full min-w-0 rounded-ui-sm border bg-transparent text-ui-lg outline-none"
            style={{ height: uiPx(39), padding: `${uiPx(6)} ${uiPx(35)} ${uiPx(6)} ${uiPx(15)}`, borderColor: 'var(--mila-topbar-crumb)', color: 'var(--mila-topbar-crumb)' }}
            placeholder="Search all boards"
          />
          <Button type="button" variant="ghost" size="small" onClick={() => closeSearch(true)} className="sr-only" aria-label="Close search"><X size={ICON_SIZE.md} /></Button>
        </div>

        <div className="flex shrink-0 items-start gap-2 text-xs" style={{ height: uiPx(35), padding: `${uiPx(7)} ${uiPx(24)} 0`, color: 'var(--mila-text-secondary)' }}>
          <label htmlFor="search-sort" className="sr-only">Sort</label>
          <Select id="search-sort" value={sort} onChange={event => { setSort(event.target.value); setActiveRowIdentity(null); setHasKeyboardFocus(false); }} className="h-5 min-w-0 flex-1 rounded bg-transparent px-0 py-0 font-semibold outline-none" style={{ color: 'var(--mila-ctx-text)' }}>
            <option value="viewed">Last viewed</option>
            <option value="modified">Last modified</option>
            <option value="relevance">Relevance</option>
          </Select>
        </div>

        <div className="relative flex h-9 shrink-0 items-center border-b px-3" style={{ borderColor: 'var(--mila-ctx-divider)' }}>
          <div className="flex items-center gap-1">
            <Button type="button" variant="ghost" size="small"
              ref={peopleTriggerRef}

              className="flex min-w-0 items-center gap-2 rounded px-2 py-1.5 text-xs hover:bg-black/5"
              aria-expanded={isPeopleOpen}
              aria-controls={isPeopleOpen ? 'search-people-picker' : undefined}
              onClick={() => setIsPeopleOpen(open => !open)}
            >
              <Users size={ICON_SIZE.sm} aria-hidden="true" />
              <span className="truncate">{sharedWith ? `Shared with ${[sharedWith.firstName, sharedWith.lastName].filter(Boolean).join(' ') || 'person'}` : 'Shared with people'}</span>
            </Button>
            {sharedWith && <Button type="button" variant="ghost" size="small" className="rounded px-1 text-xs opacity-60 hover:opacity-100" aria-label="Clear collaborator filter" onClick={() => { setSharedWith(null); setActiveRowIdentity(null); setHasKeyboardFocus(false); }}>×</Button>}
          </div>
          {isPeopleOpen && <div id="search-people-picker" data-search-people-picker className="absolute left-2 top-full z-raised mt-1 w-[calc(100%-16px)] overflow-hidden rounded-ui-sm border shadow-xl" style={{ backgroundColor: 'var(--mila-ctx-bg)', borderColor: 'var(--mila-ctx-border)', color: 'var(--mila-ctx-text)' }}>
            <label className="sr-only" htmlFor="search-people-query">Filter by collaborator</label>
            <Input
              ref={peopleInputRef}
              id="search-people-query"
              value={peopleQuery}
              onChange={event => setPeopleQuery(event.target.value)}
              onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setIsPeopleOpen(false); } }}
              className="h-9 w-full border-b bg-transparent px-3 text-xs outline-none"
              style={{ borderColor: 'var(--mila-ctx-divider)' }}
              placeholder="Find a collaborator"
            />
            <div className="max-h-44 overflow-y-auto p-1" role="listbox" aria-label="Collaborators">
              {peopleLoading && <p className="px-2 py-3 text-xs opacity-60">Loading collaborators…</p>}
              {!peopleLoading && peopleError && <p role="alert" className="px-2 py-3 text-xs text-danger-text">{peopleError}</p>}
              {!peopleLoading && !peopleError && people.length === 0 && <p className="px-2 py-3 text-xs opacity-60">No collaborators found</p>}
              {people.map((person: any) => {
                const name = [person.firstName, person.lastName].filter(Boolean).join(' ') || 'Collaborator';
                return <Button type="button" variant="ghost" size="small" key={person.userId} role="option" aria-selected={sharedWith?.userId === person.userId} className="flex w-full items-center justify-between rounded px-2 py-2 text-left text-xs hover:bg-black/5" onClick={() => { setSharedWith(person); setActiveRowIdentity(null); setHasKeyboardFocus(false); setIsPeopleOpen(false); focusSearchInput(); }}>
                  <span className="truncate">{name}</span>
                  {sharedWith?.userId === person.userId && <Check size={ICON_SIZE.sm} aria-hidden="true" />}
                </Button>;
              })}
              {!peopleLoading && !peopleError && morePeopleAvailable && <p className="px-2 py-2 text-ui-2xs opacity-60">Type a name to find more collaborators</p>}
            </div>
          </div>}
        </div>

        <div className="flex shrink-0 items-center text-ui-sm font-semibold" style={{ height: uiPx(34), padding: `0 ${uiPx(24)}`, backgroundColor: 'color-mix(in srgb, var(--mila-black) 4%, transparent)', color: 'var(--mila-ctx-text)' }}>
          {query.trim() ? `${totalMatches} ${totalMatches === 1 ? 'match' : 'matches'} · ${totalBoards} ${totalBoards === 1 ? 'board' : 'boards'}` : 'Recently viewed'}
        </div>

        <div ref={resultsRef} id="search-results" role="listbox" aria-label={query.trim() ? 'Search results' : 'Recently viewed boards'} className="min-h-0 flex-1 overflow-y-auto" style={{ padding: `${uiPx(16)} ${uiPx(24)}` }}>
          {isLoading && <p className="px-3 py-6 text-center text-sm" style={{ color: 'var(--mila-text-muted)' }}>Searching…</p>}
          {!isLoading && searchError && <p className="px-3 py-6 text-center text-sm text-danger-text" role="alert">{searchError}</p>}
          {!isLoading && !searchError && groups.length === 0 && <p className="px-3 py-6 text-center text-sm" style={{ color: 'var(--mila-text-muted)' }}>{query.trim() ? `No results for “${query.trim()}”` : 'No recently viewed boards'}</p>}
          {!isLoading && !searchError && groups.map((group: any) => {
            const BoardIcon = getBoardIcon(group.icon || 'pen');
            const boardRowIndex = selectableRows.findIndex((row: any) => row.group === group && row.match === null);
            return (
              <div key={`${group.namespace}:${group.boardId}`} role="group" aria-label={group.pathLabel || group.title}>
                <Button type="button" variant="ghost" size="small"
                  id={`search-result-${boardRowIndex}`}

                  role="option"
                  aria-selected={boardRowIndex === selectedIndex}
                  className={`flex w-full items-center gap-3.5 rounded py-2 text-left ${keyboardFocusedRow && boardRowIndex === selectedIndex ? 'focused' : ''}`}
                  style={{ backgroundColor: boardRowIndex === selectedIndex ? 'var(--mila-ctx-hover)' : 'transparent' }}
                  onMouseEnter={() => focusSearchRow(boardRowIndex)}
                  onClick={() => choose(group, null)}
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-ui-lg text-white" style={{ backgroundColor: group.color || DEFAULT_BOARD_COLOR }}>
                    <BoardIcon size={ICON_SIZE.xl} fill="currentColor" style={{ color: /^#[0-9a-f]{6}$/i.test(group.secondaryColor || '') ? group.secondaryColor : undefined }} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-ui-lg font-semibold" style={{ color: 'var(--mila-topbar-crumb)' }}>{group.pathLabel || group.title || 'Board'}</span>
                    <span className="block text-ui-sm" style={{ color: 'var(--mila-text-muted-ink)' }}>{formatContentCounts({ boardCount: group.boardCount || 0, cardCount: group.cardCount || 0, fileCount: group.fileCount || 0 })}{group.matchCount > 0 ? ` · ${group.matchCount} ${group.matchCount === 1 ? 'match' : 'matches'}` : ''}</span>
                  </span>
                </Button>
                {(group.matches || []).map((match: any) => {
                  const rowIndex = selectableRows.findIndex((row: any) => row.group === group && row.match?.itemId === match.itemId && row.match?.containerId === match.containerId);
                  const Icon = match.type === 'board' ? getBoardIcon(group.icon || 'pen') : (icons[match.type] || FileText);
                  return (
                    <Button type="button" variant="ghost" size="small"
                      key={`${match.itemId}:${match.containerId || ''}`}
                      id={`search-result-${rowIndex}`}

                      role="option"
                      aria-selected={rowIndex === selectedIndex}
                      className={`flex w-full items-start gap-2 rounded py-1.5 pl-13.5 pr-0 text-left ${keyboardFocusedRow && rowIndex === selectedIndex ? 'focused' : ''}`}
                      style={{ backgroundColor: rowIndex === selectedIndex ? 'var(--mila-ctx-hover)' : 'transparent' }}
                      onMouseEnter={() => focusSearchRow(rowIndex)}
                      onClick={() => choose(group, match)}
                    >
                      <Icon size={ICON_SIZE.sm} className="mt-0.5 shrink-0 opacity-70" />
                      <span className="min-w-0">
                        <span className="block truncate text-xs font-medium">{match.label || match.type || 'Item'}</span>
                        {typeof match.snippet === 'string' && match.snippet.trim() !== (match.label || '').trim() && <span className="block line-clamp-2 text-ui-xs opacity-70">{match.snippet}</span>}
                      </span>
                    </Button>
                  );
                })}
                {group.truncated && <div className="pl-13.5">
                  {getMatchState(group)?.error && <p className="mb-1 text-ui-xs text-danger-text" role="alert">{getMatchState(group).error}</p>}
                  <Button type="button" variant="ghost" size="small"

                    className="py-1 text-ui-xs font-medium opacity-70 hover:opacity-100 disabled:opacity-50"
                    disabled={getMatchState(group)?.loading}
                    onClick={() => { loadMoreMatches(group); focusSearchInput(); }}
                    aria-label={`Show more matches in ${group.title || 'board'}`}
                  >
                    {getMatchState(group)?.loading ? 'Loading matches…' : 'Show more matches'}
                  </Button>
                </div>}
              </div>
            );
          })}
          {!isLoading && searchError && groups.length > 0 && <p className="px-3 py-2 text-xs text-danger-text" role="alert">{searchError}</p>}
          {hasMore && <Button type="button" variant="ghost" size="small" className="mt-2 w-full rounded px-3 py-2 text-left text-xs hover:bg-black/5" disabled={loadingMore} onClick={() => { loadMore(); focusSearchInput(); }}>{loadingMore ? 'Loading…' : 'Load more results'}</Button>}
        </div>


      </section>
    </div>,
    document.body
  );
}

export default function SearchPalette(props: any) {
  return <SearchPaletteSession key={`${props.actorKey || ''}\u0000${props.initialQuery || ''}\u0000${props.initialLabelId || ''}`} {...props} />;
}
