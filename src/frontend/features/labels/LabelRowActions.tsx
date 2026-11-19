import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Check, ChevronRight, MoreHorizontal, Palette, Pencil, Trash2 } from 'lucide-react';
import { ITEM_ACCENT_PRESETS } from '../../../shared/domain/itemColor';
import { isValidBoardColorPalette } from '../../../shared/domain/boardDefaultColorPalette';
import { ContextMenuDivider, ContextMenuRow, ContextMenuSurface } from '../../components/ContextMenuPrimitives';
import { focusFirstMenuControl, handleContextMenuKeyDown } from '../../components/contextMenuKeyboard';
import { usePopupPosition } from '../../hooks/usePopupPosition';
import { api } from '../../lib/api';
import { isValidLabelId } from '../../../shared/domain/linkLabels';
import { useLinkLabelContext } from './LabelContext';
import { labelUsagePath } from '../../../shared/api/routes';
import { ICON_SIZE } from '../../lib/uiScale';

const LABEL_COLORS = [{ name: 'White', value: '#ffffff' }, ...ITEM_ACCENT_PRESETS];

export default function LabelRowActions({ label, open, disabled = false, busy = false, onOpenChange, onRename, onRecolor, onDelete, onSearchLabel, suggestedColors = [], usageScopeKey = '', popupRef, colorDraftCommitRef }: any) {
  const { createColorPreviewToken, updateColorPreview, clearColorPreview, getLabelColor } = useLinkLabelContext();
  const triggerRef = useRef<any>(null);
  const colorCommitRef = useRef(false);
  const colorCommitPromiseRef = useRef<any>(null);
  const actionContinuationRef = useRef<any>(null);
  const deleteCommitRef = useRef(false);
  const searchCommitRef = useRef(false);
  const onOpenChangeRef = useRef(onOpenChange);
  const onSearchLabelRef = useRef(onSearchLabel);
  const labelRef = useRef(label);
  const canonicalColorRef = useRef(label.color?.toLowerCase());
  const propColorRef = useRef(label.color?.toLowerCase());
  const actionSessionRef = useRef(0);
  const customColorDraftRef = useRef<any>(null);
  const commitCustomColorRef = useRef<any>(null);
  const registeredDraftCommitRef = useRef(null);
  const previewTokenRef = useRef(null);
  const colorTriggerRef = useRef<any>(null);
  const deleteTriggerRef = useRef(null);
  const [page, setPage] = useState('actions');
  const [customColorDraft, setCustomColorDraft] = useState<any>(null);
  const [customColorCommitPending, setCustomColorCommitPending] = useState(false);
  const [usageState, setUsageState] = useState<any>(null);
  const usageRequestRef = useRef(0);
  const usageIdentity = `${usageScopeKey}\u0000${label.id}`;
  const currentUsageState: any = open && usageState?.identity === usageIdentity ? usageState : null;
  const boardSuggestedColors = isValidBoardColorPalette(suggestedColors) ? suggestedColors : [];
  const clearPreviewToken = useCallback((token: any) => {
    if (!token) return;
    clearColorPreview?.(token);
    if (previewTokenRef.current === token) previewTokenRef.current = null;
  }, [clearColorPreview]);
  const clearOwnedPreview = useCallback(() => clearPreviewToken(previewTokenRef.current), [clearPreviewToken]);
  const publishColorPreview = useCallback((color: any) => {
    if (!previewTokenRef.current) previewTokenRef.current = createColorPreviewToken?.(label.id) || null;
    if (previewTokenRef.current) updateColorPreview?.(previewTokenRef.current, color);
  }, [createColorPreviewToken, label.id, updateColorPreview]);
  const displayedColor = getLabelColor?.(label) || label.color;

  useEffect(() => { onOpenChangeRef.current = onOpenChange; }, [onOpenChange]);
  useEffect(() => { onSearchLabelRef.current = onSearchLabel; }, [onSearchLabel]);
  useLayoutEffect(() => {
    labelRef.current = label;
    const propColor = label.color?.toLowerCase();
    if (propColorRef.current !== propColor) {
      propColorRef.current = propColor;
      canonicalColorRef.current = propColor;
    }
  }, [label]);
  useLayoutEffect(() => {
    const session = actionSessionRef.current + 1;
    actionSessionRef.current = session;
    return () => {
      clearOwnedPreview();
      if (actionSessionRef.current === session) actionSessionRef.current += 1;
    };
  }, [clearOwnedPreview, open, usageIdentity]);
  useEffect(() => {
    const requestId = ++usageRequestRef.current;
    if (!open || !usageScopeKey || !isValidLabelId(label.id)) return undefined;
    const controller = new AbortController();
    api.get(labelUsagePath(label.id), { signal: controller.signal, cache: 'no-store' })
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

  const runAndKeepOpen = async (action: any) => {
    const result = await action();
    if (result === false) return false;
    return true;
  };

  const commitCustomColor = useCallback(async () => {
    if (colorCommitPromiseRef.current) return colorCommitPromiseRef.current;
    const color = customColorDraftRef.current?.toLowerCase();
    if (!color) return true;
    const actionSession = actionSessionRef.current;
    const previewToken = previewTokenRef.current;
    const registeredDraftCommit = registeredDraftCommitRef.current;
    if (!/^#[\da-f]{6}$/i.test(color) || color === canonicalColorRef.current) {
      customColorDraftRef.current = null;
      clearPreviewToken(previewToken);
      if (actionSessionRef.current === actionSession) {
        if (colorDraftCommitRef.current === registeredDraftCommit) colorDraftCommitRef.current = null;
        if (registeredDraftCommitRef.current === registeredDraftCommit) registeredDraftCommitRef.current = null;
        setCustomColorDraft(null);
      }
      return true;
    }
    colorCommitRef.current = true;
    setCustomColorCommitPending(true);
    const promise: Promise<any> = Promise.resolve().then(() => onRecolor?.(labelRef.current, color)).then(result => {
      if (result === false) return false;
      canonicalColorRef.current = color;
      const ownsPreview = previewTokenRef.current === previewToken;
      clearPreviewToken(previewToken);
      if (actionSessionRef.current === actionSession && ownsPreview) {
        customColorDraftRef.current = null;
        if (colorDraftCommitRef.current === registeredDraftCommit) colorDraftCommitRef.current = null;
        if (registeredDraftCommitRef.current === registeredDraftCommit) registeredDraftCommitRef.current = null;
        setCustomColorDraft(null);
      }
      return true;
    }).finally(() => {
      colorCommitRef.current = false;
      setCustomColorCommitPending(false);
      if (colorCommitPromiseRef.current === promise) colorCommitPromiseRef.current = null;
    });
    colorCommitPromiseRef.current = promise;
    return promise;
  }, [clearPreviewToken, colorDraftCommitRef, onRecolor]);

  useEffect(() => { commitCustomColorRef.current = commitCustomColor; }, [commitCustomColor]);

  const runAfterColorCommit = (action: any) => {
    const actionSession = actionSessionRef.current;
    if (actionContinuationRef.current?.session === actionSession) return actionContinuationRef.current.promise;
    const hasDraftOrPending = Boolean(customColorDraftRef.current || colorCommitPromiseRef.current);
    if (disabled || busy && !hasDraftOrPending) return Promise.resolve(false);
    const committed = page === 'color' && hasDraftOrPending ? commitCustomColor() : Promise.resolve(true);
    const promise: Promise<any> = Promise.resolve(committed).then(succeeded => {
      if (!succeeded || actionSessionRef.current !== actionSession) return false;
      return action();
    }).finally(() => {
      if (actionContinuationRef.current?.promise === promise) actionContinuationRef.current = null;
    });
    actionContinuationRef.current = { session: actionSession, promise };
    return promise;
  };

  useEffect(() => {
    if (!open) return undefined;
    const actionSession = actionSessionRef.current;
    const hasPendingColor = () => Boolean(customColorDraftRef.current || colorCommitPromiseRef.current);
    const isOutsideActionPopup = (event: any) => !popupRef.current?.contains(event.target);
    const closeAfterCommit = async (restoreFocus: any) => {
      const committed = await commitCustomColor();
      if (committed && actionSessionRef.current === actionSession) {
        onOpenChangeRef.current?.(false);
        if (restoreFocus) requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }));
      }
    };
    const onPointerOrMouseDown = (event: any) => {
      if (event.defaultPrevented) return;
      const outside = isOutsideActionPopup(event);
      if (!hasPendingColor()) {
        if (colorCommitRef.current && outside) {
          event.preventDefault();
          event.stopPropagation();
        } else if (outside && !triggerRef.current?.contains(event.target)) {
          onOpenChangeRef.current?.(false);
        }
        return;
      }
      if (outside && !triggerRef.current?.contains(event.target)) {
        event.preventDefault();
        event.stopPropagation();
        void closeAfterCommit(false);
      } else {
        void commitCustomColor();
      }
    };
    const onKeyDown = (event: any) => {
      if (!hasPendingColor()) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        void commitCustomColor().then(committed => {
          if (!committed || actionSessionRef.current !== actionSession) return;
          setPage('actions');
          requestAnimationFrame(() => colorTriggerRef.current?.focus({ preventScroll: true }));
        });
        return;
      }
      if (event.key === 'Tab') {
        event.preventDefault();
        event.stopPropagation();
        void closeAfterCommit(true);
        return;
      }
      void commitCustomColor();
    };
    document.addEventListener('pointerdown', onPointerOrMouseDown, true);
    document.addEventListener('mousedown', onPointerOrMouseDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerOrMouseDown, true);
      document.removeEventListener('mousedown', onPointerOrMouseDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [commitCustomColor, label.id, open, page, popupRef]);

  useEffect(() => () => {
    if (colorDraftCommitRef?.current === registeredDraftCommitRef.current) colorDraftCommitRef.current = null;
  }, [colorDraftCommitRef]);

  const chooseColor = async (color: any) => {
    if (colorCommitRef.current) return;
    if (color.toLowerCase() === canonicalColorRef.current && !customColorDraftRef.current) return;
    customColorDraftRef.current = null;
    colorDraftCommitRef.current = null;
    registeredDraftCommitRef.current = null;
    setCustomColorDraft(null);
    publishColorPreview(color);
    const previewToken = previewTokenRef.current;
    const actionSession = actionSessionRef.current;
    colorCommitRef.current = true;
    try {
      const result = await runAndKeepOpen(() => onRecolor?.(labelRef.current, color));
      if (result) {
        canonicalColorRef.current = color.toLowerCase();
        const ownsPreview = previewTokenRef.current === previewToken;
        clearPreviewToken(previewToken);
        if (actionSessionRef.current === actionSession && ownsPreview) {
          customColorDraftRef.current = null;
          colorDraftCommitRef.current = null;
          registeredDraftCommitRef.current = null;
          setCustomColorDraft(null);
        }
      }
    }
    finally { colorCommitRef.current = false; }
  };
  const searchLabel = async () => {
    if (searchCommitRef.current) return;
    searchCommitRef.current = true;
    try {
      await runAfterColorCommit(() => {
        close();
        onSearchLabelRef.current?.(labelRef.current);
      });
    } finally {
      searchCommitRef.current = false;
    }
  };
  const handleKeyDown = (event: any) => {
    handleContextMenuKeyDown(event, event.currentTarget, {
    onClose: () => close(),
    onEscape: () => {
      if (page !== 'actions') {
        const focusTarget: any = page === 'color' ? colorTriggerRef.current : deleteTriggerRef.current;
        setPage('actions');
        requestAnimationFrame(() => focusTarget?.focus({ preventScroll: true }));
      } else close(true);
    },
    onTab: () => close(true)
    });
  };
  const menuBusy = busy && !customColorCommitPending;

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
      onClick={event => {
        event.stopPropagation();
        if (!open) {
          setPage('actions');
          customColorDraftRef.current = null;
          clearOwnedPreview();
          colorDraftCommitRef.current = null;
          registeredDraftCommitRef.current = null;
          setCustomColorDraft(null);
          setUsageState(null);
          onOpenChange?.(true);
          return;
        }
        void runAfterColorCommit(() => onOpenChangeRef.current?.(false));
      }}
    ><MoreHorizontal size={ICON_SIZE.md} aria-hidden="true" /></button>
    {open && typeof document !== 'undefined' && createPortal(
      <div ref={popupRef} data-label-row-actions className="fixed z-menu-top flex flex-wrap items-start gap-1 overflow-y-auto" style={{ minWidth: 'calc(208px * var(--mila-ui-scale))', maxWidth: 'calc(100vw - 16px)', maxHeight: 'calc(100vh - 16px)' }} onPointerDown={event => event.stopPropagation()}>
        <ContextMenuSurface data-label-action-page="actions" className="w-52 shrink-0" aria-label={`${label.name} actions`} onKeyDown={handleKeyDown}>
          <ContextMenuRow disabled={disabled || menuBusy} onClick={() => { void runAfterColorCommit(() => { close(); onRename?.(labelRef.current); }); }}><Pencil size={ICON_SIZE.sm} />Rename</ContextMenuRow>
          <ContextMenuRow ref={colorTriggerRef} disabled={disabled || menuBusy} aria-haspopup="menu" aria-expanded={page === 'color'} onClick={() => { void runAfterColorCommit(() => setPage(page === 'color' ? 'actions' : 'color')); }}><Palette size={ICON_SIZE.sm} />Change color<ChevronRight size={ICON_SIZE.sm} className="ml-auto" /></ContextMenuRow>
          <ContextMenuRow ref={deleteTriggerRef} disabled={disabled || menuBusy} aria-haspopup="menu" aria-expanded={page === 'delete'} className="text-danger-text" onClick={() => { void runAfterColorCommit(() => setPage(page === 'delete' ? 'actions' : 'delete')); }}><Trash2 size={ICON_SIZE.sm} />Delete<ChevronRight size={ICON_SIZE.sm} className="ml-auto" /></ContextMenuRow>
          <ContextMenuDivider margin={4} />
          <div className="px-3 py-2 text-xs">
            <p role={usageState?.error ? 'alert' : 'status'} aria-live="polite" className={usageState?.error ? 'text-danger-text' : 'opacity-70'}>
              {!usageScopeKey ? '' : currentUsageState?.loading || !currentUsageState ? 'Loading usage…' : currentUsageState.error || (currentUsageState.count != null ? `Used on ${currentUsageState.count} items` : '')}
            </p>
            <button type="button" disabled={disabled || menuBusy} className="mt-1 underline underline-offset-2 disabled:opacity-50" onClick={searchLabel}>Search this label</button>
          </div>
        </ContextMenuSurface>
      {page === 'color' && <ContextMenuSurface data-label-action-page="color" className="w-52 shrink-0" aria-label={`${label.name} color`} onKeyDown={handleKeyDown}>
          <ContextMenuRow disabled={disabled || menuBusy} onClick={() => { void runAfterColorCommit(() => setPage('actions')); }}><ArrowLeft size={ICON_SIZE.sm} />Change color</ContextMenuRow>
          <ContextMenuDivider margin={4} />
          <div className="grid grid-cols-4 gap-2 px-2 py-2" aria-label="Label colors">
            {LABEL_COLORS.map(color => <button key={color.name} type="button" aria-label={color.name} title={color.name}
              aria-pressed={displayedColor?.toLowerCase() === color.value.toLowerCase()}
              className="relative h-6 w-6 rounded-full border focus-visible:outline focus-visible:outline-2"
              style={{ backgroundColor: color.value, borderColor: 'var(--mila-ctx-border)' }}
              disabled={disabled || menuBusy}
              onClick={() => { void runAfterColorCommit(() => chooseColor(color.value)); }}>
              {displayedColor?.toLowerCase() === color.value.toLowerCase() && <Check size={ICON_SIZE.sm} className="absolute inset-0 m-auto" style={{ color: color.value.toLowerCase() === '#ffffff' ? '#333333' : undefined }} aria-hidden="true" />}
            </button>)}
          </div>
          {boardSuggestedColors.length > 0 && <>
            <ContextMenuDivider margin={4} />
            <div className="grid grid-cols-4 gap-2 px-2 py-2" aria-label="Board suggested colors">
              {boardSuggestedColors.map((color: any, index: any) => <button key={`suggested-${index}-${color}`} type="button" aria-label={`Suggested color ${index + 1} ${color}`} title={`Suggested color ${index + 1} ${color}`}
                aria-pressed={displayedColor?.toLowerCase() === color.toLowerCase()}
                className="relative h-6 w-6 rounded-full border focus-visible:outline focus-visible:outline-2"
                style={{ backgroundColor: color, borderColor: 'var(--mila-ctx-border)' }}
                disabled={disabled || menuBusy}
                onClick={() => { void runAfterColorCommit(() => chooseColor(color)); }}>
                {displayedColor?.toLowerCase() === color.toLowerCase() && <Check size={ICON_SIZE.sm} className="absolute inset-0 m-auto" style={{ color: color.toLowerCase() === '#ffffff' ? '#333333' : undefined }} aria-hidden="true" />}
              </button>)}
            </div>
          </>}
          <ContextMenuDivider margin={4} />
          <label className="flex cursor-pointer items-center gap-2 px-3 py-2 text-xs">
            <span className="relative h-5 w-5 shrink-0 rounded-full border" style={{ backgroundColor: customColorDraft || displayedColor, borderColor: 'var(--mila-ctx-border)' }}>
              <input key={`${label.id}:${label.color}`} type="color" aria-label="Choose custom label color" defaultValue={label.color || '#ffffff'} disabled={disabled || busy}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                onInput={event => {
                  if (colorCommitRef.current) {
                    event.currentTarget.value = customColorDraftRef.current || label.color || '#ffffff';
                    return;
                  }
                  customColorDraftRef.current = event.currentTarget.value;
                  registeredDraftCommitRef.current = commitCustomColorRef.current;
                  colorDraftCommitRef.current = commitCustomColorRef.current;
                  setCustomColorDraft(event.currentTarget.value);
                  publishColorPreview(event.currentTarget.value);
                }}
                onChange={() => {}}
                onBlur={() => { void commitCustomColor(); }} />
            </span>
            <span>Custom color…</span>
          </label>
        </ContextMenuSurface>}
        {page === 'delete' && <ContextMenuSurface data-label-action-page="delete" className="w-56 shrink-0" aria-label={`Delete ${label.name}`} onKeyDown={handleKeyDown}>
          <ContextMenuRow disabled={disabled || menuBusy} onClick={() => { void runAfterColorCommit(() => setPage('actions')); }}><ArrowLeft size={ICON_SIZE.sm} />Delete label</ContextMenuRow>
          <ContextMenuDivider margin={4} />
          <p className="px-3 py-2 text-center text-xs">Delete this label?</p>
          <div className="flex gap-2 px-2 pb-2">
            <button type="button" disabled={menuBusy} className="mila-context-menu-row flex-1 rounded px-2 text-sm" onClick={() => { void runAfterColorCommit(() => setPage('actions')); }}>Cancel</button>
            <button type="button" disabled={disabled || menuBusy} className="mila-context-menu-row flex-1 rounded px-2 text-sm text-danger-text" onClick={() => {
              void runAfterColorCommit(async () => {
                if (deleteCommitRef.current) return;
                deleteCommitRef.current = true;
                try { const succeeded = await runAndKeepOpen(() => onDelete?.(labelRef.current)); if (succeeded) close(true); }
                finally { deleteCommitRef.current = false; }
              });
            }}>Delete</button>
          </div>
        </ContextMenuSurface>}
      </div>, document.body
    )}
  </>;
}
