import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../../lib/api';
import { useMentionPickerContext } from './MentionPickerContext';
import { getMountedEditorView } from '../notes/getMountedEditorView';

const MAX_QUERY_LENGTH = 80;
const MENU_WIDTH = 320;
const MENU_MAX_HEIGHT = 310;
const EMPTY_RESULTS = { people: [] as any, hasMore: false, signature: null as any };

function getMentionMatch(editor: any) {
  const view = getMountedEditorView(editor);
  if (!editor?.isEditable || !editor.isFocused || !view || !editor.state.selection.empty) return null;
  const { $from } = editor.state.selection;
  const parent = $from.parent;
  if (!parent?.isTextblock || parent.type.name === 'codeBlock') return null;
  if ($from.marks().some((mark: any) => mark.type.name === 'code')) return null;
  const previous = $from.nodeBefore;
  if (previous?.marks?.some((mark: any) => mark.type.name === 'code')) return null;

  const before = parent.textBetween(0, $from.parentOffset, '\n', '\ufffc');
  const match = before.match(/(^|[\s([{])@((?:[\p{L}\p{M}\p{N}._+'’ʼ-]+(?: [\p{L}\p{M}\p{N}._+'’ʼ-]+)*)?)$/u);
  if (!match) return null;
  const query = match[2];
  if (query.length > MAX_QUERY_LENGTH) return null;
  const from = $from.pos - query.length - 1;
  const to = $from.pos;
  if (from < 0 || to <= from) return null;
  let coords;
  try { coords = view.coordsAtPos(to); }
  catch { return null; }
  return { query: query.trim(), from, to, coords };
}

function currentScale() {
  if (typeof document === 'undefined') return 1;
  const value = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--mila-ui-scale'));
  return Number.isFinite(value) && value > 0 ? value : 1;
}

function placeMenu(coords: any, scale: any) {
  const width = Math.min(MENU_WIDTH * scale, Math.max(0, window.innerWidth - 16));
  const height = Math.min(MENU_MAX_HEIGHT * scale, Math.max(0, window.innerHeight - 16));
  const left = Math.max(8, Math.min(coords.left, window.innerWidth - width - 8));
  const below = coords.bottom + 6;
  const top = below + height <= window.innerHeight - 8
    ? below
    : Math.max(8, coords.top - height - 6);
  return { left, top, width, maxHeight: height };
}

function MentionSuggestionPopup({ id, state, people, loading, error, activeIndex, onChoose, onInvite, onMove, hasMore, canInvite }: any) {
  const enabled = people.filter((person: any) => person.canMention === true);
  const notShared = people.filter((person: any) => person.canMention !== true);
  const scale = currentScale();
  const style = placeMenu(state.coords, scale);
  const itemStyle = { minHeight: 50 * scale };
  const label = (person: any) => `${person.firstName || ''} ${person.lastName || ''}`.trim() || 'Board member';

  return createPortal(
    <div
      id={id}
      className="fixed z-[120] overflow-x-hidden overflow-y-auto rounded-md border border-gray-200 bg-white text-gray-900 shadow-xl dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100"
      style={style}
      role="listbox"
      aria-label="Mention suggestions"
      data-note-mention-listbox
      data-note-toolbar
      onMouseDown={event => event.preventDefault()}
      onKeyDown={event => event.stopPropagation()}
    >
      {loading && <div className="px-3 py-2 text-sm text-gray-500" role="status">Searching…</div>}
      {error && <div className="px-3 py-2 text-sm text-gray-500" role="status">Suggestions are unavailable.</div>}
      {!loading && !error && enabled.map((person: any, index: any) => (
        <div
          key={person.userId}
          id={`${id}-option-${person.userId}`}
          className={`flex w-full cursor-pointer items-center gap-2 px-3 text-sm ${index === activeIndex ? 'bg-gray-100 dark:bg-gray-700' : ''}`}
          style={itemStyle}
          role="option"
          aria-selected={index === activeIndex}
          onMouseEnter={() => onMove(index)}
          onClick={() => onChoose(person)}
        >
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gray-200 text-xs font-medium dark:bg-gray-600" aria-hidden="true">
            {(person.firstName || person.lastName || '?').slice(0, 1).toUpperCase()}
          </span>
          <span className="min-w-0 truncate">{label(person)}</span>
        </div>
      ))}
      {!loading && !error && notShared.length > 0 && (
        <div className="border-t border-gray-200 dark:border-gray-700" role="group" aria-label="Not sharing this board">
          <div className="px-3 py-2 text-xs text-gray-500">Not sharing this board</div>
          {notShared.map((person: any) => (
            <div key={person.userId} className="flex items-center gap-2 px-3 py-1.5 text-sm text-gray-500" style={itemStyle} aria-disabled={!canInvite}>
              <span className="min-w-0 flex-1 truncate">{label(person)}</span>
              {canInvite && <button type="button" className="shrink-0 text-xs text-blue-600 hover:underline dark:text-blue-400" onClick={() => onInvite()}>Invite</button>}
            </div>
          ))}
        </div>
      )}
      {hasMore && <div className="sr-only">More suggestions are available. Type to narrow the list.</div>}
    </div>,
    document.body
  );
}

/**
 * Adds a scoped, cancellable mention suggestion menu to one rich-text editor.
 * The caller must run `handleKeyDown` before editor-specific Enter/Tab handlers.
 */
export function useMentionPicker({ editor, mode, enabled = true }: any) {
  const context: any = useMentionPickerContext();
  const listboxId = `mention-suggestions-${useId().replaceAll(':', '')}`;
  const contextRef = useRef<any>(context);
  const editorRef = useRef(editor);
  const dismissedRef = useRef(null);
  const matchRef = useRef<any>(null);
  const requestRef = useRef<any>(null);
  const [match, setMatch] = useState<any>(null);
  const [result, setResult] = useState(EMPTY_RESULTS);
  const [errorSignature, setErrorSignature] = useState(null);
  const [activeSelection, setActiveSelection] = useState({ signature: null, index: 0 });

  const resultRef = useRef(result);
  const allowedMode = mode === 'note' || mode === 'todo' || mode === 'comment';
  const contextReady = Boolean(context?.boardLoaded && !context.readOnly && context.boardId && context.boardKey);
  const scopeKey = contextReady ? `${context.actorKey || ''}\u0000${context.boardKey}\u0000${context.boardId}` : '';
  const active = Boolean(enabled && allowedMode && contextReady && editor?.isEditable);
  useLayoutEffect(() => {
    contextRef.current = context;
    editorRef.current = editor;
    resultRef.current = result;
  }, [context, editor, result]);
  const close = useCallback(({ dismissCurrent = false }: any = {}) => {
    if (dismissCurrent && matchRef.current) dismissedRef.current = matchRef.current.signature;
    matchRef.current = null;
    setMatch(null);
    setResult(EMPTY_RESULTS);
    setErrorSignature(null);
    setActiveSelection({ signature: null, index: 0 });
    requestRef.current?.abort();
    requestRef.current = null;
  }, []);

  const readMatch = useCallback(() => {
    const currentEditor = editorRef.current;
    const currentContext: any = contextRef.current;
    const ready = enabled && allowedMode && currentContext?.boardLoaded && !currentContext.readOnly
      && currentContext.boardId && currentContext.boardKey && currentEditor?.isEditable;
    const previous: any = matchRef.current;
    const next: any = ready ? getMentionMatch(currentEditor) : null;
    if (next) {
      next.scopeKey = `${currentContext.actorKey || ''}\u0000${currentContext.boardKey}\u0000${currentContext.boardId}`;
      next.signature = `${next.scopeKey}\u0000${next.from}\u0000${next.to}\u0000${next.query}`;
    }
    if (dismissedRef.current && dismissedRef.current !== next?.signature) dismissedRef.current = null;
    if (previous && previous.signature !== next?.signature) {
      setResult(EMPTY_RESULTS);
      setErrorSignature(null);
    }
    matchRef.current = next;
    setMatch((previous: any) => {
      if (!next || dismissedRef.current === next.signature) return null;
      if (previous?.signature === next.signature && previous.coords.left === next.coords.left
        && previous.coords.top === next.coords.top && previous.coords.bottom === next.coords.bottom) return previous;
      return next;
    });
  }, [allowedMode, enabled]);

  useEffect(() => {
    if (!active || !editor) {
      return undefined;
    }
    const refresh = () => readMatch();
    const onBlur = () => close();
    editor.on('selectionUpdate', refresh);
    editor.on('transaction', refresh);
    editor.on('focus', refresh);
    editor.on('blur', onBlur);
    window.addEventListener('resize', refresh);
    window.addEventListener('scroll', refresh, true);
    refresh();
    return () => {
      editor.off('selectionUpdate', refresh);
      editor.off('transaction', refresh);
      editor.off('focus', refresh);
      editor.off('blur', onBlur);
      window.removeEventListener('resize', refresh);
      window.removeEventListener('scroll', refresh, true);
    };
  }, [active, close, editor, readMatch]);

  const querySignature = active && match?.scopeKey === scopeKey ? match.signature : null;
  const queryText = active && match?.scopeKey === scopeKey ? match.query : null;
  useEffect(() => {
    if (!querySignature || queryText === null) {
      requestRef.current?.abort();
      requestRef.current = null;
      return undefined;
    }
    const controller = new AbortController();
    requestRef.current?.abort();
    requestRef.current = controller;
    let current = true;
    const query = queryText.slice(0, MAX_QUERY_LENGTH);
    const url = `/api/boards/${encodeURIComponent(context?.boardId || '')}/mention-candidates?q=${encodeURIComponent(query)}`;
    const isCurrent = () => {
      const liveContext: any = contextRef.current;
      const liveScope = liveContext?.boardLoaded && !liveContext.readOnly && liveContext.boardId && liveContext.boardKey
        ? `${liveContext.actorKey || ''}\u0000${liveContext.boardKey}\u0000${liveContext.boardId}`
        : '';
      const liveMatch = getMentionMatch(editorRef.current);
      return matchRef.current?.signature === querySignature && liveScope === scopeKey
        && liveMatch?.from === matchRef.current.from && liveMatch?.to === matchRef.current.to
        && liveMatch?.query === matchRef.current.query;
    };
    api.get(url, { signal: controller.signal, cache: 'no-store' }).then(data => {
      if (!current || controller.signal.aborted || requestRef.current !== controller
        || !isCurrent()) return;
      const people = Array.isArray(data?.people) ? data.people.filter((person: any) => (
        person && typeof person.userId === 'string'
        && (typeof person.firstName === 'string' || typeof person.lastName === 'string')
      )) : [];
      setResult({ people, hasMore: data?.hasMore === true, signature: querySignature });
      setErrorSignature(null);
    }).catch(() => {
      if (!current || controller.signal.aborted || requestRef.current !== controller
        || !isCurrent()) return;
      setResult({ ...EMPTY_RESULTS, signature: querySignature });
      setErrorSignature(querySignature);
    });
    return () => {
      current = false;
      controller.abort();
      if (requestRef.current === controller) requestRef.current = null;
    };
  }, [context?.boardId, querySignature, queryText, scopeKey]);

  const resultIsCurrent = Boolean(querySignature && result.signature === querySignature);
  const people = resultIsCurrent ? result.people : EMPTY_RESULTS.people;
  const enabledPeople = useMemo(() => people.filter((person: any) => person.canMention === true), [people]);
  const requestedActiveIndex = activeSelection.signature === querySignature ? activeSelection.index : 0;
  const activeIndex = Math.max(0, Math.min(requestedActiveIndex, enabledPeople.length - 1));
  const error = querySignature !== null && errorSignature === querySignature;
  const loading = querySignature !== null && !resultIsCurrent && !error;
  const popupVisible = Boolean(match && querySignature && (loading || error || (resultIsCurrent && people.length > 0)));
  const activeOptionId = popupVisible && enabledPeople[activeIndex]
    ? `${listboxId}-option-${enabledPeople[activeIndex].userId}`
    : null;
  useLayoutEffect(() => {
    if (!popupVisible || !activeOptionId) return;
    const menu = document.getElementById(listboxId);
    const option = document.getElementById(activeOptionId);
    if (!menu || !option) return;
    const menuRect = menu.getBoundingClientRect();
    const optionRect = option.getBoundingClientRect();
    if (optionRect.top < menuRect.top) menu.scrollTop -= menuRect.top - optionRect.top;
    else if (optionRect.bottom > menuRect.bottom) menu.scrollTop += optionRect.bottom - menuRect.bottom;
  }, [activeOptionId, listboxId, popupVisible]);
  useLayoutEffect(() => {
    const element = getMountedEditorView(editor)?.dom;
    if (!element) return undefined;
    if (popupVisible) {
      element.setAttribute('aria-controls', listboxId);
      element.setAttribute('aria-haspopup', 'listbox');
      element.setAttribute('aria-autocomplete', 'list');
      element.setAttribute('aria-expanded', 'true');
      if (activeOptionId) element.setAttribute('aria-activedescendant', activeOptionId);
      else element.removeAttribute('aria-activedescendant');
    } else {
      element.removeAttribute('aria-controls');
      element.removeAttribute('aria-haspopup');
      element.removeAttribute('aria-autocomplete');
      element.removeAttribute('aria-expanded');
      element.removeAttribute('aria-activedescendant');
    }
    return () => {
      element.removeAttribute('aria-controls');
      element.removeAttribute('aria-haspopup');
      element.removeAttribute('aria-autocomplete');
      element.removeAttribute('aria-expanded');
      element.removeAttribute('aria-activedescendant');
    };
  }, [activeOptionId, editor, listboxId, popupVisible]);

  const choose = useCallback((person: any) => {
    const current: any = matchRef.current;
    const currentEditor = editorRef.current;
    const currentContext: any = contextRef.current;
    if (!current || !currentEditor?.isEditable || current.scopeKey !== `${currentContext?.actorKey || ''}\u0000${currentContext?.boardKey || ''}\u0000${currentContext?.boardId || ''}`
      || !currentContext?.boardLoaded || currentContext.readOnly || person?.canMention !== true
      || resultRef.current.signature !== current.signature
      || !resultRef.current.people.some((candidate: any) => candidate.userId === person.userId && candidate.canMention === true)
      || !currentEditor.state.selection.empty) return false;
    const latest = getMentionMatch(currentEditor);
    if (!latest || latest.from !== current.from || latest.to !== current.to || latest.query !== current.query) return false;
    const command = currentEditor.commands.insertMention;
    if (typeof command !== 'function') return false;
    const inserted = command({ userId: person.userId, label: `${person.firstName || ''} ${person.lastName || ''}`.trim() }, { from: current.from, to: current.to });
    if (inserted === false) return false;
    close();
    return true;
  }, [close]);

  const handleKeyDown = useCallback((event: any) => {
    if (!popupVisible || !match || match.scopeKey !== scopeKey || event.isComposing || event.keyCode === 229) return false;
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false;
    if (event.repeat) {
      if (['ArrowDown', 'ArrowUp', 'Enter', 'Tab'].includes(event.key)) {
        event.preventDefault();
        event.stopPropagation();
        return true;
      }
      return false;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close({ dismissCurrent: true });
      return true;
    }
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && enabledPeople.length > 0) {
      event.preventDefault();
      event.stopPropagation();
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      setActiveSelection(selection => {
        const index = selection.signature === querySignature ? selection.index : 0;
        const current = Math.max(0, Math.min(index, enabledPeople.length - 1));
        return { signature: querySignature, index: (current + delta + enabledPeople.length) % enabledPeople.length };
      });
      return true;
    }
    if (event.key === 'Enter' || event.key === 'Tab') {
      event.preventDefault();
      event.stopPropagation();
      if (!loading && enabledPeople.length > 0) choose(enabledPeople[activeIndex]);
      return true;
    }
    return false;
  }, [activeIndex, choose, close, enabledPeople, loading, match, popupVisible, querySignature, scopeKey]);

  const popup = popupVisible && match && match.scopeKey === scopeKey ? (
    <MentionSuggestionPopup
      id={listboxId}
      state={match}
      people={people}
      loading={loading}
      error={error}
      activeIndex={activeIndex}
      hasMore={resultIsCurrent && result.hasMore}
      canInvite={Boolean(context?.onInvite)}
      onChoose={choose}
      onMove={(index: any) => setActiveSelection({ signature: querySignature, index })}
      onInvite={() => {
        close();
        contextRef.current?.onInvite?.();
      }}
    />
  ) : null;

  return { handleKeyDown, popup, close };
}
