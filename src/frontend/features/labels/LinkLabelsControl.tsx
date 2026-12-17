import { useNoteToolbarPopup } from '../notes/noteToolbarPopups';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Plus, Search, Tag, X } from 'lucide-react';
import { Button, Input, MenuItem, EmptyState } from '@the-open-board-foundation/milaboard-design/react';
import { getNoteForegroundColor } from '../../../shared/domain/itemColor';
import { getDefaultLabelColor } from './labelDefaultColor';
import { useLinkLabelContext } from './LabelContext';
import LabelRowActions from './LabelRowActions';
import { usePopupPosition } from '../../hooks/usePopupPosition';
import { ICON_SIZE } from '../../lib/uiScale';

const cleanSearch = (value: any) => value.trim().toLowerCase();

function stopEvent(event: any) {
  event.stopPropagation();
}

export default function LinkLabelsControl({
  labels = [],
  toolbarLabel = 'Add labels',
  editorRail = false,
  rail = false,
  locale = 'en',
  suggestedColors = [],
  selectedLabelStates = {},
  disabled = false,
  error = '',
  suggestionGroups = [],
  suggestionsLoading = false,
  suggestionsError = '',
  onRetrySuggestions,
  onOpenChange,
  onToggleLabel,
  onSubmitLabel,
  onRenameLabel,
  onRecolorLabel,
  onDeleteLabel,
  usageScopeKey = '',
  onSearchLabel
}: any) {
  const sideRail = rail || editorRail;
  const { getLabelColor } = useLinkLabelContext();
  const [open, setOpen] = useState(false);
  const { open: claimPopup, close: releasePopup } = useNoteToolbarPopup();
  const close = useCallback(() => {
    setOpen(false);
    releasePopup();
  }, [releasePopup]);
  const [query, setQuery] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [draftName, setDraftName] = useState('');
  const [activeActionLabelId, setActiveActionLabelId] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState('');
  const triggerRef = useRef<any>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const popupRef = useRef<any>(null);
  const actionPopupRef = useRef<any>(null);
  const actionColorDraftCommitRef = useRef(null);
  const inputRef = useRef<any>(null);
  const submitLockRef = useRef(false);
  const renameCommitRef = useRef<any>(null);
  const renameSessionRef = useRef<any>(null);
  const renameCommitHandlerRef = useRef<any>(null);
  const usableLabels = useMemo(() => (Array.isArray(labels) ? labels : []).filter(label => label.readOnly !== true), [labels]);
  const filtered = useMemo(() => {
    const needle = cleanSearch(query);
    return needle ? usableLabels.filter(label => String(label.name || '').toLowerCase().includes(needle)) : [];
  }, [query, usableLabels]);
  const suggestionRows = useMemo(() => (Array.isArray(suggestionGroups) ? suggestionGroups : [])
    .map(group => ({ ...group, labels: (Array.isArray(group.labels) ? group.labels : []).filter((label: any) => label.readOnly !== true) }))
    .filter(group => group.labels.length), [suggestionGroups]);
  const exactMatch = usableLabels.find(label => label.name.toLowerCase() === query.toLowerCase());

  useEffect(() => {
    onOpenChange?.(open);
  }, [onOpenChange, open]);
  useEffect(() => () => onOpenChange?.(false), [onOpenChange]);

  usePopupPosition({
    open, popupRef, anchorRef: triggerRef, placement: sideRail ? 'right-start' : 'bottom-start',
    minimumRightSideWidth: sideRail ? 230 : undefined, gap: 6
  });
  const closeFromKeyboard = useCallback(() => {
    close();
    const previous = returnFocusRef.current;
    const target = editorRail && previous?.isConnected ? previous : triggerRef.current;
    target?.focus({ preventScroll: true });
  }, [close, editorRail]);

  useLayoutEffect(() => {
    if (open) inputRef.current?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const closeOutside = (event: any) => {
      if (popupRef.current?.contains(event.target) || actionPopupRef.current?.contains(event.target)) return;
      const actionColorDraftCommit: any = actionColorDraftCommitRef.current;
      if (actionColorDraftCommit) {
        event.preventDefault();
        event.stopPropagation();
        Promise.resolve(actionColorDraftCommit()).then(committed => {
          if (committed) {
            setActiveActionLabelId(null);
            close();
          }
        });
        return;
      }
      const renameSession: any = renameSessionRef.current;
      if (triggerRef.current?.contains(event.target) && !renameSession) return;
      if (renameSession) {
        event.preventDefault();
        event.stopPropagation();
        Promise.resolve(renameCommitHandlerRef.current?.(renameSession.label)).then(committed => {
          if (committed && !renameSessionRef.current) close();
        });
        return;
      }
      close();
    };
    const escapeOutside = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
      if (event.target instanceof Node && (popupRef.current?.contains(event.target) || actionPopupRef.current?.contains(event.target))) return;
      event.preventDefault();
      event.stopPropagation();
      closeFromKeyboard();
    };
    document.addEventListener('pointerdown', closeOutside, true);
    if (sideRail) document.addEventListener('keydown', escapeOutside, true);
    return () => {
      document.removeEventListener('pointerdown', closeOutside, true);
      if (sideRail) document.removeEventListener('keydown', escapeOutside, true);
    };
  }, [close, closeFromKeyboard, open, sideRail]);

  const run = useCallback(async (id: any, action: any) => {
    setBusyId(id);
    setActionError('');
    try { return await action(); }
    catch (error: any) { setActionError(error?.message || 'Could not update label.'); return false; }
    finally { setBusyId(null); }
  }, []);
  const toggleLabel = (label: any) => { void run(label.id, () => onToggleLabel?.(label)); };
  const submit = async (event: any) => {
    event?.preventDefault?.();
    event?.stopPropagation?.();
    if (disabled || submitting || submitLockRef.current || !query.trim()) return;
    submitLockRef.current = true;
    const value = query;
    setSubmitting(true);
    setActionError('');
    try {
      const result = exactMatch
        ? await onSubmitLabel?.(exactMatch, value)
        : await onSubmitLabel?.({ name: value.trim(), color: getDefaultLabelColor(value, locale) }, value);
      if (result === false) setActionError('This label could not be added. Check the board and try again.');
      else setQuery('');
    } catch (error: any) {
      setActionError(error?.message || 'Could not create or add this label.');
    } finally { submitLockRef.current = false; setSubmitting(false); }
  };
  const beginRename = (label: any) => {
    if (renameCommitRef.current) return;
    renameCommitRef.current = null;
    renameSessionRef.current = { label, value: label.name };
    setActiveActionLabelId(null);
    setEditingId(label.id);
    setDraftName(label.name);
  };
  const commitRename = useCallback(async (label: any) => {
    const session: any = renameSessionRef.current;
    if (!session || session.label.id !== label.id) return true;
    if (renameCommitRef.current?.id === label.id) return renameCommitRef.current.promise;
    const name = session.value.trim();
    if (!name || name.length > 30 || name === label.name) {
      renameSessionRef.current = null;
      setEditingId(null);
      return true;
    }
    const promise: Promise<any> = Promise.resolve().then(() => run(label.id, () => onRenameLabel?.(label, name))).then(result => {
      if (result !== false) {
        if (renameSessionRef.current === session) {
          renameSessionRef.current = null;
          setEditingId(null);
        }
        return true;
      }
      return false;
    }).finally(() => {
      if (renameCommitRef.current?.promise === promise) renameCommitRef.current = null;
    });
    renameCommitRef.current = { id: label.id, promise };
    return promise;
  }, [onRenameLabel, run]);
  useEffect(() => { renameCommitHandlerRef.current = commitRename; }, [commitRename]);
  const renderLabelRow = (label: any) => {
    const readOnly = disabled || label.readOnly === true;
    const selection = selectedLabelStates[label.id];
    const editing = editingId === label.id && !readOnly;
    const displayColor = getLabelColor?.(label) || label.color;
    return <div key={label.id} className="flex items-center gap-1 rounded px-1 py-1 hover:bg-black/5">
      {editing
        ? <Input autoFocus value={draftName} maxLength={30} readOnly={busyId === label.id} aria-label="Rename label" className="min-w-0 flex-1 rounded px-2 py-1 text-sm outline outline-1 outline-black/20 read-only:opacity-75" onFocus={event => event.currentTarget.select()} onChange={event => { if (renameCommitRef.current?.id === label.id) return; renameSessionRef.current = { label, value: event.target.value }; setDraftName(event.target.value); }} onBlur={() => { void commitRename(label); }} onKeyDown={event => { event.stopPropagation(); if (renameCommitRef.current?.id === label.id) return; if (event.key === 'Enter') { event.preventDefault(); void commitRename(label); } if (event.key === 'Escape') { event.preventDefault(); renameSessionRef.current = null; setEditingId(null); } }} onClick={stopEvent} onDoubleClick={stopEvent} />
        : <Button type="button" variant="ghost" size="small" disabled={readOnly || busyId === label.id} aria-pressed={selection === 'all'} aria-label={`${selection === 'all' ? 'Remove' : 'Add'} ${label.name}`} className="flex min-w-0 flex-1 items-center gap-2 rounded px-1 py-1 text-left disabled:cursor-default" onClick={() => toggleLabel(label)} onDoubleClick={event => { event.preventDefault(); event.stopPropagation(); beginRename(label); }} onKeyDown={event => { if (event.key === 'Enter' || event.key === 'F2') { event.preventDefault(); event.stopPropagation(); beginRename(label); } }}>
          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded border" style={{ borderColor: displayColor, backgroundColor: selection === 'all' ? displayColor : 'transparent', color: getNoteForegroundColor(displayColor) || '#ffffff' }}>
            {selection === 'all' ? <Check size={ICON_SIZE.sm} aria-hidden="true" /> : selection === 'some' ? <span className="h-0.5 w-2 bg-current" /> : null}
          </span>
          <span className="min-w-0 flex-1 truncate rounded-full px-2 py-1 text-sm" style={{ backgroundColor: displayColor, color: getNoteForegroundColor(displayColor) || '#ffffff' }}>{label.name}</span>
        </Button>}
      {!readOnly && !editing && <LabelRowActions
        label={label}
        open={activeActionLabelId === label.id && usableLabels.some(item => item.id === label.id)}
        disabled={readOnly}
        busy={busyId === label.id}
        popupRef={actionPopupRef}
        colorDraftCommitRef={actionColorDraftCommitRef}
        suggestedColors={suggestedColors}
        usageScopeKey={usageScopeKey}
        onOpenChange={(nextOpen: any) => setActiveActionLabelId(nextOpen ? label.id : null)}
        onRename={beginRename}
        onRecolor={(target: any, color: any) => run(target.id, () => onRecolorLabel?.(target, color))}
        onDelete={(target: any) => run(target.id, () => onDeleteLabel?.(target))}
        onSearchLabel={(target: any) => {
          setActiveActionLabelId(null);
          close();
          setQuery('');
          onSearchLabel?.(target);
        }}
      />}
    </div>;
  };

  return <>
    <button
      ref={triggerRef}
      type="button"
      data-note-toolbar
      aria-label="Add labels"
      aria-haspopup="dialog"
      aria-expanded={open}
      disabled={disabled}
      className={`mila-link-toolbar-control flex w-full shrink-0 flex-col items-center text-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-edge-focus disabled:cursor-not-allowed disabled:opacity-50 ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}
      onPointerDown={event => {
        event.stopPropagation();
        if (editorRail) event.preventDefault();
      }}
      onClick={event => {
        event.stopPropagation();
        if (open) { close(); return; }
        const currentFocus = event.currentTarget.ownerDocument.activeElement;
        returnFocusRef.current = currentFocus instanceof HTMLElement && currentFocus.isContentEditable ? currentFocus : null;
        if (claimPopup(() => {
          if (renameSessionRef.current || actionColorDraftCommitRef.current) return false;
          setActiveActionLabelId(null);
          close();
        })) setOpen(true);
      }}
    >
      <span className="mila-link-toolbar-control-icon mila-toolbar-icon flex items-center justify-center"><Tag size={ICON_SIZE.md} strokeWidth={2} aria-hidden="true" /></span>
      <span className="mila-link-toolbar-control-label mila-toolbar-label select-none">{toolbarLabel}</span>
    </button>
    {open && typeof document !== 'undefined' && createPortal(
      <section
        ref={popupRef}
        role="dialog"
        aria-label="Add labels"
        data-note-toolbar={sideRail ? '' : undefined}
        data-note-toolbar-menu={sideRail ? '' : undefined}
        className={`fixed z-banner flex max-h-[min(420px,var(--mila-popup-max-height,calc(100vh-16px)))] max-w-[var(--mila-popup-max-width,calc(100vw-16px))] flex-col overflow-hidden rounded border shadow-xl ${sideRail ? 'w-[300px]' : 'w-[320px]'}`}
        style={{ backgroundColor: 'var(--mila-menu-bg)', color: 'var(--mila-menu-text)', borderColor: 'var(--mila-menu-border)' }}
        onPointerDown={stopEvent}
        onClick={stopEvent}
        onKeyDown={event => {
          if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
          event.preventDefault();
          event.stopPropagation();
          closeFromKeyboard();
        }}
      >
        <form className="flex items-center gap-2 border-b px-3 py-2" style={{ borderColor: 'var(--mila-menu-border)' }} onSubmit={submit}>
          <Search size={ICON_SIZE.md} aria-hidden="true" className="shrink-0 opacity-60" />
          <Input ref={inputRef} value={query} maxLength={30} aria-label="Search or create a label" placeholder="Enter label name..." className="min-w-0 flex-1 bg-transparent text-sm outline-none" onChange={event => setQuery(event.target.value)} />
          {query && <Button variant="ghost" size="small" type="button" aria-label="Clear search" className="shrink-0 rounded p-1 opacity-70 hover:bg-black/10" onClick={() => { setQuery(''); inputRef.current?.focus(); }}><X size={ICON_SIZE.sm} /></Button>}
          {query.trim() && <Button variant="ghost" size="small" type="submit" disabled={submitting} aria-label={exactMatch ? `Add ${exactMatch.name}` : 'Create label'} className="shrink-0 rounded p-1 hover:bg-black/10 disabled:opacity-50"><Plus size={ICON_SIZE.md} /></Button>}
        </form>
        {(actionError || error || suggestionsError) && <p role="alert" className="px-3 py-2 text-xs text-danger-text">{actionError || error || suggestionsError}</p>}
        {suggestionsError && <Button variant="link" size="small" type="button" className="px-3 pb-2 text-left text-xs underline" onClick={onRetrySuggestions}>Retry suggestions</Button>}
        <div className="min-h-0 flex-1 overflow-y-auto p-1">
          {(query.trim() ? [{ id: 'search-results', title: '', labels: filtered }] : suggestionRows).map(group => <div key={group.id}>
            {!query.trim() && group.title && <p className="px-3 pb-1 pt-2 text-ui-xs font-medium opacity-60">{group.title}</p>}
            {group.labels.map(renderLabelRow)}
          </div>)}
          {!query.trim() && !suggestionRows.length && suggestionsLoading && <p className="px-3 py-3 text-center text-xs opacity-60">Loading suggestions…</p>}
          {!query.trim() && !suggestionRows.length && !suggestionsLoading && !suggestionsError && <EmptyState title="Labels let you visually categorize your content." className="px-3 py-4 text-center text-xs opacity-60" />}
          {query.trim() && !exactMatch && <MenuItem disabled={submitting} className="flex w-full items-center gap-2 rounded px-3 py-2 text-left text-sm hover:bg-black/5 disabled:opacity-50" onClick={submit}><Plus size={ICON_SIZE.sm} className="shrink-0" /><span className="min-w-0 truncate">Create “{query.trim()}”</span></MenuItem>}
        </div>
      </section>,
      document.body
    )}
  </>;
}
