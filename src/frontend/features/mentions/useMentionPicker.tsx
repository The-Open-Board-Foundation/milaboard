import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../../lib/api';
import { useMentionPickerContext } from './MentionPickerContext';
import { getMountedEditorView } from '../notes/getMountedEditorView';
import { boardMentionCandidatesPath } from '../../../shared/api/routes';

const MAX_QUERY_LENGTH = 80;
const MENU_WIDTH = 320;
const MENU_MAX_HEIGHT = 310;
const EMPTY_RESULTS = { people: [] as any, hasMore: false, signature: null as any };

const isCodeMark = (mark: any) => mark.type.name === 'code';

function canMatchMentionAt(editor: any, view: any) {
  if (!editor?.isEditable || !editor.isFocused || !view || !editor.state.selection.empty) return false;
  const { $from } = editor.state.selection;
  const parent = $from.parent;
  if (!parent?.isTextblock || parent.type.name === 'codeBlock') return false;
  if ($from.marks().some(isCodeMark)) return false;
  return !$from.nodeBefore?.marks?.some(isCodeMark);
}

function getMentionMatch(editor: any) {
  const view = getMountedEditorView(editor);
  if (!view || !canMatchMentionAt(editor, view)) return null;
  const { $from } = editor.state.selection;
  const parent = $from.parent;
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

const personName = (person: any) => `${person.firstName || ''} ${person.lastName || ''}`.trim();

const LISTBOX_ARIA_ATTRIBUTES = ['aria-controls', 'aria-haspopup', 'aria-autocomplete', 'aria-expanded', 'aria-activedescendant'];

function clearListboxAria(element: any) {
  for (const name of LISTBOX_ARIA_ATTRIBUTES) element.removeAttribute(name);
}

function setListboxAria(element: any, listboxId: any, activeOptionId: any) {
  element.setAttribute('aria-controls', listboxId);
  element.setAttribute('aria-haspopup', 'listbox');
  element.setAttribute('aria-autocomplete', 'list');
  element.setAttribute('aria-expanded', 'true');
  if (activeOptionId) element.setAttribute('aria-activedescendant', activeOptionId);
  else element.removeAttribute('aria-activedescendant');
}

function scrollOptionIntoView(listboxId: any, activeOptionId: any) {
  const menu = document.getElementById(listboxId);
  const option = document.getElementById(activeOptionId);
  if (!menu || !option) return;
  const menuRect = menu.getBoundingClientRect();
  const optionRect = option.getBoundingClientRect();
  if (optionRect.top < menuRect.top) menu.scrollTop -= menuRect.top - optionRect.top;
  else if (optionRect.bottom > menuRect.bottom) menu.scrollTop += optionRect.bottom - menuRect.bottom;
}

const isValidCandidate = (person: any) => person && typeof person.userId === 'string'
  && (typeof person.firstName === 'string' || typeof person.lastName === 'string');

const contextScopeKey = (context: any) => `${context?.actorKey || ''}\u0000${context?.boardKey || ''}\u0000${context?.boardId || ''}`;

const isMentionableContext = (context: any) => Boolean(context?.boardLoaded) && !context.readOnly;

function isChosenPersonCurrent(current: any, editor: any, context: any, person: any, result: any) {
  if (!current || !editor?.isEditable || current.scopeKey !== contextScopeKey(context)) return false;
  if (!isMentionableContext(context) || person?.canMention !== true) return false;
  if (result.signature !== current.signature) return false;
  if (!result.people.some((candidate: any) => candidate.userId === person.userId && candidate.canMention === true)) return false;
  return editor.state.selection.empty;
}

const sameMatchRange = (latest: any, current: any) => Boolean(latest)
  && latest.from === current.from && latest.to === current.to && latest.query === current.query;

const stopKeyEvent = (event: any) => {
  event.preventDefault();
  event.stopPropagation();
};

const isModifiedOrComposing = (event: any) => event.isComposing || event.keyCode === 229
  || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey;

const ARROW_DELTAS: Record<string, number> = { ArrowDown: 1, ArrowUp: -1 };

const NAVIGATION_KEYS = ['ArrowDown', 'ArrowUp', 'Enter', 'Tab'];

function getQueryState(active: boolean, match: any, scopeKey: any) {
  const currentMatch = active && match?.scopeKey === scopeKey ? match : null;
  return {
    querySignature: currentMatch ? currentMatch.signature : null,
    queryText: currentMatch ? currentMatch.query : null
  };
}

const selectionIndex = (selection: any, signature: any) => selection.signature === signature ? selection.index : 0;
const clampIndex = (index: number, count: number) => Math.max(0, Math.min(index, count - 1));

function getPopupState(match: any, querySignature: any, errorSignature: any, resultIsCurrent: boolean, peopleCount: number) {
  const error = querySignature !== null && errorSignature === querySignature;
  const loading = querySignature !== null && !resultIsCurrent && !error;
  const popupVisible = Boolean(match && querySignature && (loading || error || (resultIsCurrent && peopleCount > 0)));
  return { error, loading, popupVisible };
}

function MentionSuggestionPopup({ id, state, people, loading, error, activeIndex, onChoose, onInvite, onMove, hasMore, canInvite }: any) {
  const enabled = people.filter((person: any) => person.canMention === true);
  const notShared = people.filter((person: any) => person.canMention !== true);
  const scale = currentScale();
  const style = placeMenu(state.coords, scale);
  const itemStyle = { minHeight: 50 * scale };
  const label = (person: any) => personName(person) || 'Board member';

  return createPortal(
    <div
      id={id}
      className="fixed z-menu overflow-x-hidden overflow-y-auto rounded-md border border-menu-border bg-menu text-menu-text shadow-xl"
      style={style}
      role="listbox"
      aria-label="Mention suggestions"
      data-note-mention-listbox
      data-note-toolbar
      onMouseDown={event => event.preventDefault()}
      onKeyDown={event => event.stopPropagation()}
    >
      {loading && <div className="px-3 py-2 text-sm text-menu-muted" role="status">Searching…</div>}
      {error && <div className="px-3 py-2 text-sm text-menu-muted" role="status">Suggestions are unavailable.</div>}
      {!loading && !error && enabled.map((person: any, index: any) => (
        <div
          key={person.userId}
          id={`${id}-option-${person.userId}`}
          className={`flex w-full cursor-pointer items-center gap-2 px-3 text-sm ${index === activeIndex ? 'bg-menu-hover' : ''}`}
          style={itemStyle}
          role="option"
          aria-selected={index === activeIndex}
          onMouseEnter={() => onMove(index)}
          onClick={() => onChoose(person)}
        >
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-chip text-xs font-medium" aria-hidden="true">
            {(person.firstName || person.lastName || '?').slice(0, 1).toUpperCase()}
          </span>
          <span className="min-w-0 truncate">{label(person)}</span>
        </div>
      ))}
      {!loading && !error && notShared.length > 0 && (
        <div className="border-t border-menu-border" role="group" aria-label="Not sharing this board">
          <div className="px-3 py-2 text-xs text-menu-muted">Not sharing this board</div>
          {notShared.map((person: any) => (
            <div key={person.userId} className="flex items-center gap-2 px-3 py-1.5 text-sm text-menu-muted" style={itemStyle} aria-disabled={!canInvite}>
              <span className="min-w-0 flex-1 truncate">{label(person)}</span>
              {canInvite && <button type="button" className="shrink-0 text-xs text-accent hover:underline" onClick={() => onInvite()}>Invite</button>}
            </div>
          ))}
        </div>
      )}
      {hasMore && <div className="sr-only">More suggestions are available. Type to narrow the list.</div>}
    </div>,
    document.body
  );
}

function getMentionScope(context: any) {
  if (!context?.boardLoaded || context.readOnly || !context.boardId || !context.boardKey) return '';
  return `${context.actorKey || ''}\u0000${context.boardKey}\u0000${context.boardId}`;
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
  const allowedMode = ['note', 'todo', 'comment'].includes(mode);
  const scopeKey = getMentionScope(context);
  const active = Boolean(enabled && allowedMode && scopeKey && editor?.isEditable);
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
    const currentScope = enabled && allowedMode ? getMentionScope(currentContext) : '';
    const ready = currentScope && currentEditor?.isEditable;
    const previous: any = matchRef.current;
    const next: any = ready ? getMentionMatch(currentEditor) : null;
    if (next) {
      next.scopeKey = currentScope;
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

  const { querySignature, queryText } = getQueryState(active, match, scopeKey);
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
    const url = `${boardMentionCandidatesPath(context?.boardId || '')}?q=${encodeURIComponent(query)}`;
    const isCurrent = () => matchRef.current?.signature === querySignature
      && getMentionScope(contextRef.current) === scopeKey
      && sameMatchRange(getMentionMatch(editorRef.current), matchRef.current);
    api.get(url, { signal: controller.signal, cache: 'no-store' }).then(data => {
      if (!current || controller.signal.aborted || requestRef.current !== controller
        || !isCurrent()) return;
      const people = Array.isArray(data?.people) ? data.people.filter(isValidCandidate) : [];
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
  const activeIndex = clampIndex(selectionIndex(activeSelection, querySignature), enabledPeople.length);
  const { error, loading, popupVisible } = getPopupState(match, querySignature, errorSignature, resultIsCurrent, people.length);
  const activeOptionId = popupVisible && enabledPeople[activeIndex]
    ? `${listboxId}-option-${enabledPeople[activeIndex].userId}`
    : null;
  useLayoutEffect(() => {
    if (!popupVisible || !activeOptionId) return;
    scrollOptionIntoView(listboxId, activeOptionId);
  }, [activeOptionId, listboxId, popupVisible]);
  useLayoutEffect(() => {
    const element = getMountedEditorView(editor)?.dom;
    if (!element) return undefined;
    if (popupVisible) setListboxAria(element, listboxId, activeOptionId);
    else clearListboxAria(element);
    return () => clearListboxAria(element);
  }, [activeOptionId, editor, listboxId, popupVisible]);

  const choose = useCallback((person: any) => {
    const current: any = matchRef.current;
    const currentEditor = editorRef.current;
    const currentContext: any = contextRef.current;
    if (!isChosenPersonCurrent(current, currentEditor, currentContext, person, resultRef.current)) return false;
    if (!sameMatchRange(getMentionMatch(currentEditor), current)) return false;
    const command = currentEditor.commands.insertMention;
    if (typeof command !== 'function') return false;
    const inserted = command({ userId: person.userId, label: personName(person) }, { from: current.from, to: current.to });
    if (inserted === false) return false;
    close();
    return true;
  }, [close]);

  const handleKeyDown = useCallback((event: any) => {
    if (!popupVisible || match?.scopeKey !== scopeKey || isModifiedOrComposing(event)) return false;
    if (event.repeat) {
      if (!NAVIGATION_KEYS.includes(event.key)) return false;
      stopKeyEvent(event);
      return true;
    }
    if (event.key === 'Escape') {
      stopKeyEvent(event);
      close({ dismissCurrent: true });
      return true;
    }
    const delta = ARROW_DELTAS[event.key];
    if (delta && enabledPeople.length > 0) {
      stopKeyEvent(event);
      setActiveSelection(selection => {
        const current = clampIndex(selectionIndex(selection, querySignature), enabledPeople.length);
        return { signature: querySignature, index: (current + delta + enabledPeople.length) % enabledPeople.length };
      });
      return true;
    }
    if (event.key === 'Enter' || event.key === 'Tab') {
      stopKeyEvent(event);
      if (!loading && enabledPeople.length > 0) choose(enabledPeople[activeIndex]);
      return true;
    }
    return false;
  }, [activeIndex, choose, close, enabledPeople, loading, match, popupVisible, querySignature, scopeKey]);

  const popup = popupVisible && match.scopeKey === scopeKey ? (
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
