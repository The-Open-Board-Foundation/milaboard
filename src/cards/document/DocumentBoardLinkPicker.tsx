import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../../frontend/lib/api';
import { getBoardIcon } from '../../frontend/lib/boardOptions';
import { DEFAULT_BOARD_COLOR } from '../../shared/domain/containerContent';
import { usePopupPosition } from '../../frontend/hooks/usePopupPosition';
import './document-board-link-picker.css';
import { boardLinkCandidatesPath } from '../../shared/api/routes';
import { ICON_SIZE } from '../../frontend/lib/uiScale';
import { Button, Input, Spinner } from '@the-open-board-foundation/milaboard-design/react';

const PAGE_SIZE = 20;

interface BoardCandidate {
  boardId: string;
  title: string;
  icon?: string;
  color?: string;
  secondaryColor?: string;
}

interface DocumentBoardLinkPickerProps {
  anchorRef: RefObject<HTMLElement | null>;
  onClose?: (restoreFocus?: boolean) => void;
  onChoose?: (board: BoardCandidate) => void;
}

const requestErrorMessage = (error: unknown, fallback: string) => {
  if (!error || typeof error !== 'object' || !('message' in error) || typeof error.message !== 'string') return fallback;
  return error.message || fallback;
};

const trapTab = (event: React.KeyboardEvent, panel: HTMLElement | null) => {
  const controls = [...(panel?.querySelectorAll<HTMLElement>('input:not(:disabled), button:not(:disabled)') || [])];
  const first = controls[0];
  const last = controls.at(-1);
  if (!first || !last) { event.preventDefault(); return; }
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
  event.stopPropagation();
};

const consumeKey = (event: React.KeyboardEvent) => {
  event.preventDefault();
  event.stopPropagation();
};

export default function DocumentBoardLinkPicker({ anchorRef, onClose, onChoose }: DocumentBoardLinkPickerProps) {
  const panelRef = useRef<HTMLElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const generationRef = useRef(0);
  const requestRef = useRef<AbortController | null>(null);
  const moreRequestRef = useRef<AbortController | null>(null);
  const [query, setQuery] = useState('');
  const [boards, setBoards] = useState<BoardCandidate[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [moreError, setMoreError] = useState('');
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [retryVersion, setRetryVersion] = useState(0);
  usePopupPosition({ popupRef: panelRef, anchorRef, placement: 'bottom-end', gap: 4 });

  const escape = useCallback(() => onClose?.(true), [onClose]);

  useLayoutEffect(() => {
    inputRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && (panelRef.current?.contains(event.target) || anchorRef?.current?.contains(event.target))) return;
      onClose?.();
    };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [anchorRef, onClose]);

  useEffect(() => {
    const generation = ++generationRef.current;
    requestRef.current?.abort();
    moreRequestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    const timer = window.setTimeout(async () => {
      setBoards([]);
      setActiveIndex(0);
      setLoading(true);
      setLoadingMore(false);
      setError('');
      setMoreError('');
      setNextCursor(null);
      setHasMore(false);
      const params = new URLSearchParams({ q: query, limit: String(PAGE_SIZE) });
      try {
        const result = await api.get(`${boardLinkCandidatesPath}?${params}`, { signal: controller.signal });
        if (generation !== generationRef.current || controller.signal.aborted) return;
        setBoards(Array.isArray(result?.boards) ? result.boards : []);
        setHasMore(result?.hasMore === true);
        setNextCursor(typeof result?.nextCursor === 'string' ? result.nextCursor : null);
        setLoading(false);
      } catch (requestError: unknown) {
        if (generation !== generationRef.current || controller.signal.aborted) return;
        setError(requestErrorMessage(requestError, 'Could not load boards.'));
        setLoading(false);
      }
    }, query ? 150 : 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
      moreRequestRef.current?.abort();
    };
  }, [query, retryVersion]);

  const loadMore = useCallback(async () => {
    if (!hasMore || !nextCursor || loadingMore) return;
    const generation = generationRef.current;
    const controller = new AbortController();
    moreRequestRef.current?.abort();
    moreRequestRef.current = controller;
    setLoadingMore(true);
    setMoreError('');
    const params = new URLSearchParams({ q: query, limit: String(PAGE_SIZE), cursor: nextCursor });
    try {
      const result = await api.get(`${boardLinkCandidatesPath}?${params}`, { signal: controller.signal });
      if (generation !== generationRef.current || controller.signal.aborted) return;
      const nextBoards: BoardCandidate[] = Array.isArray(result?.boards) ? result.boards : [];
      setBoards(current => {
        const seen = new Set(current.map(board => board.boardId));
        return [...current, ...nextBoards.filter(board => !seen.has(board.boardId))];
      });
      setHasMore(result?.hasMore === true);
      setNextCursor(typeof result?.nextCursor === 'string' ? result.nextCursor : null);
      setLoadingMore(false);
    } catch (requestError: unknown) {
      if (generation !== generationRef.current || controller.signal.aborted) return;
      setMoreError(requestErrorMessage(requestError, 'Could not load more boards.'));
      setLoadingMore(false);
    }
  }, [hasMore, loadingMore, nextCursor, query]);

  const chooseActive = useCallback(() => {
    const selected = boards[activeIndex];
    if (selected) onChoose?.(selected);
  }, [activeIndex, boards, onChoose]);

  useEffect(() => {
    listRef.current?.querySelector(`[data-board-option-index="${activeIndex}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  const handleInputKey = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowDown' && boards.length) {
      consumeKey(event);
      setActiveIndex(index => Math.min(index + 1, boards.length - 1));
    } else if (event.key === 'ArrowUp' && boards.length) {
      consumeKey(event);
      setActiveIndex(index => Math.max(index - 1, 0));
    } else if (event.key === 'Enter') {
      consumeKey(event);
      chooseActive();
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.nativeEvent?.isComposing || event.nativeEvent?.keyCode === 229) return;
    if (event.key === 'Escape') {
      consumeKey(event);
      escape();
    } else if (event.key === 'Tab') {
      trapTab(event, panelRef.current);
    } else if (event.target === inputRef.current) {
      handleInputKey(event);
    }
  };

  const resultsReady = !loading && !error;

  if (typeof document === 'undefined') return null;
  return createPortal(
    <section
      ref={panelRef}
      className="document-board-link-picker fixed z-menu-top"
      role="dialog"
      aria-label="Link to board"
      data-note-toolbar
      data-document-board-link-picker
      data-document-insert-menu
      onPointerDown={event => event.stopPropagation()}
      onKeyDown={handleKeyDown}
    >
      <div className="document-board-link-picker__search">
        <Input
          ref={inputRef}
          type="search"
          role="combobox"
          aria-label="Search board"
          aria-expanded="true"
          aria-controls="document-board-link-results"
          aria-activedescendant={boards.length ? `document-board-link-option-${activeIndex}` : undefined}
          value={query}
          onChange={event => {
            setBoards([]);
            setActiveIndex(0);
            setLoading(true);
            setLoadingMore(false);
            setError('');
            setMoreError('');
            setNextCursor(null);
            setHasMore(false);
            setQuery(event.target.value);
          }}
          placeholder="Search board..."
        />
      </div>
      <div ref={listRef} id="document-board-link-results" className="document-board-link-picker__results" role="listbox" aria-label="Boards">
        {loading && <div className="document-board-link-picker__message flex items-center gap-2" role="status"><Spinner size="sm" />Loading boards…</div>}
        {!loading && error && <div className="document-board-link-picker__message document-board-link-picker__error" role="alert">{error}<Button type="button" variant="link" size="small" onClick={() => { setLoading(true); setError(''); setRetryVersion(value => value + 1); }}>Retry</Button></div>}
        {resultsReady && boards.map((board, index) => {
          const Icon = getBoardIcon(board.icon);
          return <Button
            key={board.boardId}
            id={`document-board-link-option-${index}`}
            data-board-option-index={index}
            type="button"
            variant="ghost"
            role="option"
            aria-selected={index === activeIndex}
            className="document-board-link-picker__option"
            onMouseEnter={() => setActiveIndex(index)}
            onClick={() => onChoose?.(board)}
          >
            <Icon size={ICON_SIZE.md} aria-hidden="true" style={{ color: /^#[0-9a-f]{6}$/i.test(board.secondaryColor || '') ? board.secondaryColor : board.color || DEFAULT_BOARD_COLOR }} />
            <span>{board.title}</span>
          </Button>;
        })}
        {resultsReady && boards.length === 0 && <div className="document-board-link-picker__message" role="status">No boards found.</div>}
        {resultsReady && hasMore && <div className="document-board-link-picker__more">
          {moreError && <span role="alert">{moreError}</span>}
          <Button type="button" variant="secondary" size="small" disabled={loadingMore} onClick={loadMore}>{loadingMore ? 'Loading…' : moreError ? 'Try again' : 'Load more boards'}</Button>
        </div>}
      </div>
    </section>, document.body
  );
}
