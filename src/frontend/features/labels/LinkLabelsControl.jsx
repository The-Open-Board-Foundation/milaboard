import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Pencil, Plus, Search, Tag, Trash2, X } from 'lucide-react';
import { ITEM_ACCENT_PRESETS, getNoteForegroundColor } from '../../../shared/domain/itemColor.js';

const cleanSearch = value => value.trim().toLowerCase();
const makeRandomHex = () => {
  const bytes = new Uint8Array(3);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else bytes.forEach((_, index) => { bytes[index] = Math.floor(Math.random() * 256); });
  return `#${[...bytes].map(value => value.toString(16).padStart(2, '0')).join('')}`;
};
const LABEL_DEFAULT_COLORS = [
  ['white', '#ffffff'], ['grey', '#bbbec3'], ['gray', '#bbbec3'], ['cyan', '#62dbc8'],
  ['green', '#7cd651'], ['brown', '#d58558'], ['yellow', '#ffd14d'], ['orange', '#ff8d48'],
  ['red', '#ff5757'], ['pink', '#ff6ed4'], ['purple', '#ad6fff'], ['blue', '#4ebafd'], ['deep blue', '#5882f8']
];
const getDefaultColor = name => {
  const lowered = name.toLowerCase();
  return LABEL_DEFAULT_COLORS.find(([part]) => lowered.includes(part))?.[1]
    || ITEM_ACCENT_PRESETS.find(preset => lowered.includes(preset.name.toLowerCase()))?.value
    || makeRandomHex();
};

function stopEvent(event) {
  event.stopPropagation();
}

export default function LinkLabelsControl({
  labels = [],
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
  onDeleteLabel
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [position, setPosition] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [draftName, setDraftName] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState('');
  const [colorDrafts, setColorDrafts] = useState({});
  const triggerRef = useRef(null);
  const popupRef = useRef(null);
  const inputRef = useRef(null);
  const submitLockRef = useRef(false);
  const usableLabels = useMemo(() => (Array.isArray(labels) ? labels : []).filter(label => label.readOnly !== true), [labels]);
  const filtered = useMemo(() => {
    const needle = cleanSearch(query);
    return needle ? usableLabels.filter(label => String(label.name || '').toLowerCase().includes(needle)) : [];
  }, [query, usableLabels]);
  const suggestionRows = useMemo(() => (Array.isArray(suggestionGroups) ? suggestionGroups : [])
    .map(group => ({ ...group, labels: (Array.isArray(group.labels) ? group.labels : []).filter(label => label.readOnly !== true) }))
    .filter(group => group.labels.length), [suggestionGroups]);
  const exactMatch = usableLabels.find(label => label.name.toLowerCase() === query.toLowerCase());

  useEffect(() => {
    onOpenChange?.(open);
  }, [onOpenChange, open]);
  useEffect(() => () => onOpenChange?.(false), [onOpenChange]);

  useEffect(() => {
    if (!open) return undefined;
    const updatePosition = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const width = Math.min(320, window.innerWidth - 16);
      setPosition({ left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)), top: Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - 380)) });
    };
    updatePosition();
    inputRef.current?.focus({ preventScroll: true });
    const closeOutside = event => {
      if (triggerRef.current?.contains(event.target) || popupRef.current?.contains(event.target)) return;
      setOpen(false);
    };
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    document.addEventListener('pointerdown', closeOutside, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      document.removeEventListener('pointerdown', closeOutside, true);
    };
  }, [open]);

  const run = async (id, action) => {
    setBusyId(id);
    setActionError('');
    try { return await action(); }
    catch (error) { setActionError(error?.message || 'Could not update label.'); return false; }
    finally { setBusyId(null); }
  };
  const submit = async event => {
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
        : await onSubmitLabel?.({ name: value.trim(), color: getDefaultColor(value) }, value);
      if (result === false) setActionError('This label could not be added. Check the board and try again.');
      else setQuery('');
    } catch (error) {
      setActionError(error?.message || 'Could not create or add this label.');
    } finally { submitLockRef.current = false; setSubmitting(false); }
  };
  const beginRename = label => {
    setEditingId(label.id);
    setDraftName(label.name);
  };
  const commitRename = async label => {
    const name = draftName.trim();
    if (!name || name.length > 30 || name === label.name) { setEditingId(null); return; }
    if (await run(label.id, () => onRenameLabel?.(label, name)) !== false) setEditingId(null);
  };
  const renderLabelRow = label => {
    const readOnly = disabled || label.readOnly === true;
    const selection = selectedLabelStates[label.id];
    const editing = editingId === label.id && !readOnly;
    return <div key={label.id} className="flex items-center gap-1 rounded px-1 py-1 hover:bg-black/5">
      {editing
        ? <><span className="flex h-4 w-4 shrink-0 items-center justify-center rounded border" style={{ borderColor: label.color, backgroundColor: selection === 'all' ? label.color : 'transparent', color: getNoteForegroundColor(label.color) || '#ffffff' }}>{selection === 'all' ? <Check size={12} aria-hidden="true" /> : null}</span>
          <input autoFocus value={draftName} maxLength={30} aria-label="Rename label" className="min-w-0 flex-1 rounded bg-transparent outline outline-1 outline-black/20" onChange={event => setDraftName(event.target.value)} onKeyDown={event => { event.stopPropagation(); if (event.key === 'Enter') { event.preventDefault(); void commitRename(label); } if (event.key === 'Escape') { event.preventDefault(); setEditingId(null); } }} onClick={stopEvent} />
        </>
        : <button type="button" disabled={readOnly || busyId === label.id} aria-pressed={selection === 'all'} className="flex min-w-0 flex-1 items-center gap-2 rounded px-2 py-1.5 text-left text-sm disabled:cursor-default" onClick={() => void run(label.id, () => onToggleLabel?.(label))}>
          <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded border" style={{ borderColor: label.color, backgroundColor: selection === 'all' ? label.color : 'transparent', color: getNoteForegroundColor(label.color) || '#ffffff' }}>
            {selection === 'all' ? <Check size={12} aria-hidden="true" /> : selection === 'some' ? <span className="h-0.5 w-2 bg-current" /> : null}
          </span>
          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: label.color }} /><span className="min-w-0 flex-1 truncate">{label.name}</span>
        </button>}
      {!readOnly && editing
        ? <button type="button" aria-label={`Save ${label.name}`} disabled={busyId === label.id} className="rounded p-1 hover:bg-black/10" onClick={() => void commitRename(label)}><Check size={14} /></button>
        : !readOnly && <>
          <label className="relative flex h-7 w-7 cursor-pointer items-center justify-center rounded hover:bg-black/10" aria-label={`Change ${label.name} color`}>
            <span className="h-3.5 w-3.5 rounded-full" style={{ backgroundColor: colorDrafts[label.id] || label.color }} />
            <input type="color" aria-label={`Change ${label.name} color`} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" value={colorDrafts[label.id] || label.color}
              onFocus={() => setColorDrafts(current => ({ ...current, [label.id]: label.color }))}
              onChange={event => setColorDrafts(current => ({ ...current, [label.id]: event.target.value }))}
              onBlur={event => {
                const color = colorDrafts[label.id];
                setColorDrafts(current => { const next = { ...current }; delete next[label.id]; return next; });
                if (color && color.toLowerCase() !== label.color.toLowerCase()) void run(label.id, () => onRecolorLabel?.(label, color));
                event.stopPropagation();
              }} />
          </label>
          <button type="button" aria-label={`Rename ${label.name}`} className="rounded p-1 hover:bg-black/10" onClick={() => beginRename(label)}><Pencil size={13} /></button>
          <button type="button" aria-label={`Delete ${label.name}`} className="rounded p-1 hover:bg-black/10" onClick={() => { if (window.confirm(`Delete the label “${label.name}”?`)) void run(label.id, () => onDeleteLabel?.(label)); }}><Trash2 size={13} /></button>
        </>}
    </div>;
  };

  return <>
    <button
      ref={triggerRef}
      type="button"
      data-note-toolbar
      aria-label="Add labels"
      aria-expanded={open}
      disabled={disabled}
      className={`mila-link-toolbar-control flex w-full shrink-0 flex-col items-center text-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-edge-focus disabled:cursor-not-allowed disabled:opacity-50 ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}
      onPointerDown={stopEvent}
      onClick={event => { event.stopPropagation(); setOpen(value => !value); }}
    >
      <span className="mila-link-toolbar-control-icon mila-toolbar-icon flex items-center justify-center"><Tag size={16} strokeWidth={2} aria-hidden="true" /></span>
      <span className="mila-link-toolbar-control-label mila-toolbar-label select-none">Add labels</span>
    </button>
    {open && position && typeof document !== 'undefined' && createPortal(
      <section
        ref={popupRef}
        role="dialog"
        aria-label="Add labels"
        className="fixed z-[90] flex max-h-[min(420px,calc(100vh-16px))] w-[320px] max-w-[calc(100vw-16px)] flex-col overflow-hidden rounded border shadow-xl"
        style={{ left: position.left, top: position.top, backgroundColor: 'var(--mila-menu-bg)', color: 'var(--mila-menu-text)', borderColor: 'var(--mila-menu-border)' }}
        onPointerDown={stopEvent}
        onClick={stopEvent}
      >
        <form className="flex items-center gap-2 border-b px-3 py-2" style={{ borderColor: 'var(--mila-menu-border)' }} onSubmit={submit}>
          <Search size={15} aria-hidden="true" className="shrink-0 opacity-60" />
          <input ref={inputRef} autoFocus value={query} maxLength={30} aria-label="Search or create a label" placeholder="Search or create a label" className="min-w-0 flex-1 bg-transparent text-sm outline-none" onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setOpen(false); return; } event.stopPropagation(); }} />
          {query && <button type="button" aria-label="Clear search" className="rounded p-1 opacity-70 hover:bg-black/10" onClick={() => { setQuery(''); inputRef.current?.focus(); }}><X size={14} /></button>}
          {query.trim() && <button type="submit" disabled={submitting} aria-label={exactMatch ? `Add ${exactMatch.name}` : 'Create label'} className="rounded p-1 hover:bg-black/10 disabled:opacity-50"><Plus size={16} /></button>}
        </form>
        {(actionError || error || suggestionsError) && <p role="alert" className="px-3 py-2 text-xs text-red-600">{actionError || error || suggestionsError}</p>}
        {suggestionsError && <button type="button" className="px-3 pb-2 text-left text-xs underline" onClick={onRetrySuggestions}>Retry suggestions</button>}
        <div className="min-h-0 flex-1 overflow-y-auto p-1">
          {(query.trim() ? [{ id: 'search-results', title: '', labels: filtered }] : suggestionRows).map(group => <div key={group.id}>
            {!query.trim() && group.title && <p className="px-3 pb-1 pt-2 text-[11px] font-medium opacity-60">{group.title}</p>}
            {group.labels.map(renderLabelRow)}
          </div>)}
          {!query.trim() && !suggestionRows.length && suggestionsLoading && <p className="px-3 py-3 text-center text-xs opacity-60">Loading suggestions…</p>}
          {!query.trim() && !suggestionRows.length && !suggestionsLoading && !suggestionsError && <p className="px-3 py-4 text-center text-xs opacity-60">No labels yet</p>}
          {query.trim() && !exactMatch && <button type="button" disabled={submitting} className="flex w-full items-center gap-2 rounded px-3 py-2 text-left text-sm hover:bg-black/5 disabled:opacity-50" onClick={submit}><Plus size={14} />Create “{query.trim()}”</button>}
        </div>
      </section>,
      document.body
    )}
  </>;
}
