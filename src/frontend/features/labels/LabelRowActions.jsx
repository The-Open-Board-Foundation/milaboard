import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Check, ChevronRight, MoreHorizontal, Palette, Pencil, Trash2 } from 'lucide-react';
import { ITEM_ACCENT_PRESETS } from '../../../shared/domain/itemColor.js';
import { ContextMenuDivider, ContextMenuRow, ContextMenuSurface } from '../../components/ContextMenuPrimitives.jsx';
import { focusFirstMenuControl, handleContextMenuKeyDown } from '../../components/contextMenuKeyboard.js';
import { usePopupPosition } from '../../hooks/usePopupPosition.js';
import { api } from '../../lib/api.js';
import { isValidLabelId } from '../../../shared/domain/linkLabels.js';

const LABEL_COLORS = [{ name: 'White', value: '#ffffff' }, ...ITEM_ACCENT_PRESETS];

export default function LabelRowActions({ label, open, disabled = false, busy = false, onOpenChange, onRename, onRecolor, onDelete, onSearchLabel, usageScopeKey = '', popupRef, colorDraftCommitRef }) {
  const triggerRef = useRef(null);
  const colorCommitRef = useRef(false);
  const colorCommitPromiseRef = useRef(null);
  const deleteCommitRef = useRef(false);
  const searchCommitRef = useRef(false);
  const onOpenChangeRef = useRef(onOpenChange);
  const onSearchLabelRef = useRef(onSearchLabel);
  const actionSessionRef = useRef(0);
  const customColorDraftRef = useRef(null);
  const commitCustomColorRef = useRef(null);
  const registeredDraftCommitRef = useRef(null);
  const colorTriggerRef = useRef(null);
  const deleteTriggerRef = useRef(null);
  const [page, setPage] = useState('actions');
  const [customColorDraft, setCustomColorDraft] = useState(null);
  const [usageState, setUsageState] = useState(null);
  const usageRequestRef = useRef(0);
  const usageIdentity = `${usageScopeKey}\u0000${label.id}`;
  const currentUsageState = open && usageState?.identity === usageIdentity ? usageState : null;

  useEffect(() => { onOpenChangeRef.current = onOpenChange; }, [onOpenChange]);
  useEffect(() => { onSearchLabelRef.current = onSearchLabel; }, [onSearchLabel]);
  useLayoutEffect(() => {
    const session = actionSessionRef.current + 1;
    actionSessionRef.current = session;
    return () => {
      if (actionSessionRef.current === session) actionSessionRef.current += 1;
    };
  }, [open, usageIdentity]);
  useEffect(() => {
    const requestId = ++usageRequestRef.current;
    if (!open || !usageScopeKey || !isValidLabelId(label.id)) return undefined;
    const controller = new AbortController();
    api.get(`/api/labels/${encodeURIComponent(label.id)}/usage`, { signal: controller.signal, cache: 'no-store' })
      .then(result => {
        if (controller.signal.aborted || requestId !== usageRequestRef.current) return;
        if (result?.labelId !== label.id || !Number.isSafeInteger(result?.usageCount) || result.usageCount < 0) {
          throw new Error('Could not load label usage.');
        }
        setUsageState({ identity: usageIdentity, loading: false, count: result.usageCount, error: '' });
      })
      .catch(error => {
        if (controller.signal.aborted || requestId !== usageRequestRef.current) return;
        setUsageState({ identity: usageIdentity, loading: false, count: null, error: error?.message || 'Could not load label usage.' });
      });
    return () => controller.abort();
  }, [label.id, open, usageIdentity, usageScopeKey]);
  usePopupPosition({ open, popupRef, anchorRef: triggerRef, placement: 'right-start', gap: 4, topOffset: -6 });

  useLayoutEffect(() => {
    if (open) focusFirstMenuControl(popupRef.current?.querySelector('[data-label-action-page="' + page + '"]'));
  }, [open, page, popupRef]);

  const close = (restoreFocus = false) => {
    onOpenChange?.(false);
    if (restoreFocus) requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }));
  };

  const runAndKeepOpen = async action => {
    const result = await action();
    if (result === false) return false;
    return true;
  };

  const commitCustomColor = useCallback(async () => {
    if (colorCommitPromiseRef.current) return colorCommitPromiseRef.current;
    const color = customColorDraftRef.current?.toLowerCase();
    if (!color) return true;
    if (!/^#[\da-f]{6}$/i.test(color) || color === label.color?.toLowerCase()) {
      customColorDraftRef.current = null;
      colorDraftCommitRef.current = null;
      registeredDraftCommitRef.current = null;
      setCustomColorDraft(null);
      return true;
    }
    colorCommitRef.current = true;
    let promise;
    promise = Promise.resolve().then(() => onRecolor?.(label, color)).then(result => {
      if (result === false) return false;
      customColorDraftRef.current = null;
      if (colorDraftCommitRef.current === registeredDraftCommitRef.current) colorDraftCommitRef.current = null;
      registeredDraftCommitRef.current = null;
      setCustomColorDraft(null);
      return true;
    }).finally(() => {
      colorCommitRef.current = false;
      if (colorCommitPromiseRef.current === promise) colorCommitPromiseRef.current = null;
    });
    colorCommitPromiseRef.current = promise;
    return promise;
  }, [colorDraftCommitRef, label, onRecolor]);

  useEffect(() => { commitCustomColorRef.current = commitCustomColor; }, [commitCustomColor]);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = event => {
      if (popupRef.current?.contains(event.target)) return;
      if (page === 'color' && customColorDraftRef.current) {
        event.preventDefault();
        event.stopPropagation();
        void commitCustomColor().then(committed => {
          if (committed) onOpenChangeRef.current?.(false);
        });
        return;
      }
      if (triggerRef.current?.contains(event.target)) return;
      onOpenChangeRef.current?.(false);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [commitCustomColor, label.id, open, page, popupRef]);

  useEffect(() => () => {
    if (colorDraftCommitRef?.current === registeredDraftCommitRef.current) colorDraftCommitRef.current = null;
  }, [colorDraftCommitRef]);

  const chooseColor = async color => {
    if (colorCommitRef.current || color.toLowerCase() === label.color?.toLowerCase()) return;
    colorCommitRef.current = true;
    try {
      const result = await runAndKeepOpen(() => onRecolor?.(label, color));
      if (result) {
        customColorDraftRef.current = null;
        colorDraftCommitRef.current = null;
        registeredDraftCommitRef.current = null;
        setCustomColorDraft(null);
      }
    }
    finally { colorCommitRef.current = false; }
  };
  const searchLabel = async () => {
    if (disabled || busy || searchCommitRef.current) return;
    const actionSession = actionSessionRef.current;
    searchCommitRef.current = true;
    try {
      const committed = page === 'color' && customColorDraftRef.current
        ? await commitCustomColor()
        : true;
      if (!committed || actionSessionRef.current !== actionSession) return;
      close();
      onSearchLabelRef.current?.(label);
    } finally {
      searchCommitRef.current = false;
    }
  };
  const handleKeyDown = event => {
    if (page === 'color' && colorCommitRef.current && event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    handleContextMenuKeyDown(event, event.currentTarget, {
    onClose: () => close(),
    onEscape: () => {
      if (page !== 'actions') {
        const focusTarget = page === 'color' ? colorTriggerRef.current : deleteTriggerRef.current;
        if (page === 'color') {
          customColorDraftRef.current = null;
          colorDraftCommitRef.current = null;
          registeredDraftCommitRef.current = null;
          setCustomColorDraft(null);
        }
        setPage('actions');
        requestAnimationFrame(() => focusTarget?.focus({ preventScroll: true }));
      } else close(true);
    },
    onTab: () => close(true)
    });
  };

  return <>
    <button
      ref={triggerRef}
      type="button"
      aria-label={`Open actions for ${label.name}`}
      aria-haspopup="menu"
      aria-expanded={open}
      disabled={disabled || busy}
      className="shrink-0 rounded p-1 opacity-70 hover:bg-black/5 hover:opacity-100 focus-visible:outline focus-visible:outline-2 disabled:opacity-50"
      style={{ color: 'var(--mila-menu-text)' }}
      onPointerDown={event => event.stopPropagation()}
      onClick={event => { event.stopPropagation(); if (!open) { setPage('actions'); customColorDraftRef.current = null; colorDraftCommitRef.current = null; registeredDraftCommitRef.current = null; setCustomColorDraft(null); setUsageState(null); } onOpenChange?.(!open); }}
    ><MoreHorizontal size={16} aria-hidden="true" /></button>
    {open && typeof document !== 'undefined' && createPortal(
      <div ref={popupRef} data-label-row-actions className="fixed z-[130] flex flex-wrap items-start gap-1 overflow-y-auto" style={{ minWidth: 'calc(208px * var(--mila-ui-scale))', maxWidth: 'calc(100vw - 16px)', maxHeight: 'calc(100vh - 16px)' }} onPointerDown={event => event.stopPropagation()}>
        <ContextMenuSurface data-label-action-page="actions" className="w-[calc(208px*var(--mila-ui-scale))] shrink-0" aria-label={`${label.name} actions`} onKeyDown={handleKeyDown}>
          <ContextMenuRow disabled={disabled || busy} onClick={() => { onOpenChange?.(false); onRename?.(label); }}><Pencil size={14} />Rename</ContextMenuRow>
          <ContextMenuRow ref={colorTriggerRef} disabled={disabled || busy} aria-haspopup="menu" aria-expanded={page === 'color'} onClick={() => setPage(page === 'color' ? 'actions' : 'color')}><Palette size={14} />Change color<ChevronRight size={14} className="ml-auto" /></ContextMenuRow>
          <ContextMenuRow ref={deleteTriggerRef} disabled={disabled || busy} aria-haspopup="menu" aria-expanded={page === 'delete'} className="text-red-600" onClick={() => setPage(page === 'delete' ? 'actions' : 'delete')}><Trash2 size={14} />Delete<ChevronRight size={14} className="ml-auto" /></ContextMenuRow>
          <ContextMenuDivider margin={4} />
          <div className="px-3 py-2 text-xs">
            <p role={usageState?.error ? 'alert' : 'status'} aria-live="polite" className={usageState?.error ? 'text-red-600' : 'opacity-70'}>
              {!usageScopeKey ? '' : currentUsageState?.loading || !currentUsageState ? 'Loading usage…' : currentUsageState.error || (currentUsageState.count != null ? `Used on ${currentUsageState.count} items` : '')}
            </p>
            <button type="button" disabled={disabled || busy} className="mt-1 underline underline-offset-2 disabled:opacity-50" onClick={searchLabel}>Search this label</button>
          </div>
        </ContextMenuSurface>
        {page === 'color' && <ContextMenuSurface data-label-action-page="color" className="w-[calc(208px*var(--mila-ui-scale))] shrink-0" aria-label={`${label.name} color`} onKeyDown={handleKeyDown}>
          <ContextMenuRow onClick={() => setPage('actions')}><ArrowLeft size={14} />Change color</ContextMenuRow>
          <ContextMenuDivider margin={4} />
          <div className="grid grid-cols-4 gap-2 px-2 py-2" aria-label="Label colors">
            {LABEL_COLORS.map(color => <button key={color.name} type="button" aria-label={color.name} title={color.name}
              aria-pressed={label.color?.toLowerCase() === color.value.toLowerCase()}
              className="relative h-6 w-6 rounded-full border focus-visible:outline focus-visible:outline-2"
              style={{ backgroundColor: color.value, borderColor: 'var(--mila-ctx-border)' }}
              disabled={disabled || busy}
              onClick={() => chooseColor(color.value)}>
              {label.color?.toLowerCase() === color.value.toLowerCase() && <Check size={13} className="absolute inset-0 m-auto" style={{ color: color.value.toLowerCase() === '#ffffff' ? '#333333' : undefined }} aria-hidden="true" />}
            </button>)}
          </div>
          <ContextMenuDivider margin={4} />
          <label className="flex cursor-pointer items-center gap-2 px-3 py-2 text-xs">
            <span className="relative h-5 w-5 shrink-0 rounded-full border" style={{ backgroundColor: customColorDraft || label.color, borderColor: 'var(--mila-ctx-border)' }}>
              <input key={`${label.id}:${label.color}`} type="color" aria-label="Choose custom label color" defaultValue={label.color || '#ffffff'} disabled={disabled || busy}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                onChange={event => {
                  if (colorCommitRef.current) {
                    event.currentTarget.value = customColorDraftRef.current || label.color || '#ffffff';
                    return;
                  }
                  customColorDraftRef.current = event.currentTarget.value;
                  registeredDraftCommitRef.current = commitCustomColorRef.current;
                  colorDraftCommitRef.current = commitCustomColorRef.current;
                  setCustomColorDraft(event.currentTarget.value);
                }}
                onKeyDown={event => {
                  if (event.key !== 'Escape') return;
                  if (colorCommitRef.current) {
                    event.preventDefault();
                    event.stopPropagation();
                    return;
                  }
                  customColorDraftRef.current = null;
                  colorDraftCommitRef.current = null;
                  registeredDraftCommitRef.current = null;
                  setCustomColorDraft(null);
                }}
                onBlur={() => { void commitCustomColor(); }} />
            </span>
            <span>Custom color…</span>
          </label>
        </ContextMenuSurface>}
        {page === 'delete' && <ContextMenuSurface data-label-action-page="delete" className="w-[calc(224px*var(--mila-ui-scale))] shrink-0" aria-label={`Delete ${label.name}`} onKeyDown={handleKeyDown}>
          <ContextMenuRow onClick={() => setPage('actions')}><ArrowLeft size={14} />Delete label</ContextMenuRow>
          <ContextMenuDivider margin={4} />
          <p className="px-3 py-2 text-center text-xs">Delete this label?</p>
          <div className="flex gap-2 px-2 pb-2">
            <button type="button" disabled={busy} className="mila-context-menu-row flex-1 rounded px-2 text-sm" onClick={() => setPage('actions')}>Cancel</button>
            <button type="button" disabled={disabled || busy} className="mila-context-menu-row flex-1 rounded px-2 text-sm text-red-600" onClick={async () => {
              if (deleteCommitRef.current) return;
              deleteCommitRef.current = true;
              try { const succeeded = await runAndKeepOpen(() => onDelete?.(label)); if (succeeded) close(true); }
              finally { deleteCommitRef.current = false; }
            }}>Delete</button>
          </div>
        </ContextMenuSurface>}
      </div>, document.body
    )}
  </>;
}
