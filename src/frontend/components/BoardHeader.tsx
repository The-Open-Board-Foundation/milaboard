import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Maximize, Minus, Plus, UserPlus } from 'lucide-react';
import {
  ContextMenuDivider,
  ContextMenuRow,
  ContextMenuSurface
} from './ContextMenuPrimitives';
import { usePopupPosition } from '../hooks/usePopupPosition';
import { focusFirstMenuControl, handleContextMenuKeyDown } from './contextMenuKeyboard';
import { DEFAULT_SETTINGS } from '../../shared/domain/settings';
import ToggleIndicator from './ToggleIndicator';
import BoardHeaderTitle from './BoardHeaderTitle';
import { getZoomSliderPosition, getZoomSliderScale } from '../features/canvas/authenticatedZoom';
import { uiPx } from '../lib/uiScale';
import { ICON_SIZE } from '../lib/uiScale';

type SaveFeedbackPhase = 'idle' | 'saving' | 'saved' | 'fading';

export default function BoardHeader({
  title,
  onRenameTitle,
  renameTitleTriggerRef,
  onTitleEditingChange,
  saveStatus = null,
  isTemplate = false,
  backgroundColor = 'var(--mila-topbar-bg)',
  scale = 1,
  zoomMinimum = 0.4,
  viewMode = 'default',
  onZoomIn,
  onZoomOut,
  onSetZoomPercent,
  onFitContent,
  onResetZoom,
  onShare,
  exportAction,
  presentationActive = false,
  presentationSettings = (DEFAULT_SETTINGS.presentation as {focusSelected?: boolean, hideComments?: boolean, preventEditing?: boolean}),
  onStartPresentation = undefined,
  onStopPresentation = undefined,
  onUpdatePresentationSetting = undefined,
  disabled = false
}: any) {
  const triggerRef = useRef<any>(null);
  const menuRef = useRef<any>(null);

  const [isViewOpen, setIsViewOpen] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<{ status: string | null; phase: SaveFeedbackPhase }>(() => ({
    status: saveStatus,
    phase: saveStatus === 'saving' ? 'saving' : 'idle'
  }));
  const savingStartedAtRef = useRef<number | null>(null);
  if (saveFeedback.status !== saveStatus) {
    const isSaving = saveStatus === 'saving' || (saveStatus === 'saved' && saveFeedback.status === 'saving');
    setSaveFeedback({ status: saveStatus, phase: isSaving ? 'saving' : 'idle' });
  }
  const savePhase = saveFeedback.phase;
  const saveSettled = savePhase === 'saved' || savePhase === 'fading';
  const saveVisible = savePhase === 'saving' || savePhase === 'saved';
  const saveLabel = saveSettled ? 'Saved' : savePhase === 'saving' ? 'Saving…' : '';

  usePopupPosition({
    open: isViewOpen, popupRef: menuRef, anchorRef: triggerRef, placement: 'bottom-end', gap: 1,
    margin: 3, viewportEndOffset: 3, stayBelowAnchor: true
  });
  const zoomPercent = `${Math.round(scale * 100)}%`;
  const isFitView = viewMode === 'fit';

  useLayoutEffect(() => {
    if (saveStatus === 'saving') {
      savingStartedAtRef.current = performance.now();
      return;
    }
    if (saveStatus !== 'saved') {
      savingStartedAtRef.current = null;
      return;
    }
    if (savingStartedAtRef.current === null) return;

    const minSavingRemaining = Math.max(0, 900 - (performance.now() - savingStartedAtRef.current));
    const setSavedPhase = (phase: SaveFeedbackPhase) => setSaveFeedback(current =>
      current.status === 'saved' ? { ...current, phase } : current);
    const savedTimer = window.setTimeout(() => setSavedPhase('saved'), minSavingRemaining);
    const fadeTimer = window.setTimeout(() => setSavedPhase('fading'), minSavingRemaining + 4000);
    return () => {
      window.clearTimeout(savedTimer);
      window.clearTimeout(fadeTimer);
    };
  }, [saveStatus]);

  const zoomIn = () => {
    if (disabled || !onZoomIn) return;
    onZoomIn();
  };
  const zoomOut = () => {
    if (disabled || !onZoomOut) return;
    onZoomOut();
  };
  const fitToContent = () => {
    if (disabled || !onFitContent) return;
    onFitContent();
    focusFirstMenuControl(menuRef.current);
  };
  const resetZoom = () => {
    onResetZoom?.();
    focusFirstMenuControl(menuRef.current);
  };

  const closeView = (restoreFocus = false) => {
    setIsViewOpen(false);
    if (restoreFocus) requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }));
  };

  useLayoutEffect(() => {
    if (isViewOpen) focusFirstMenuControl(menuRef.current);
  }, [isViewOpen]);

  useEffect(() => {
    if (!isViewOpen) return undefined;
    const closeOnOutsidePointer = (event: any) => {
      if (menuRef.current?.contains(event.target) || triggerRef.current?.contains(event.target)) return;
      closeView();
    };
    document.addEventListener('pointerdown', closeOnOutsidePointer, true);
    return () => document.removeEventListener('pointerdown', closeOnOutsidePointer, true);
  }, [isViewOpen]);

  const menuKeyDown = (event: any) => handleContextMenuKeyDown(event, menuRef.current, {
    onClose: () => closeView(),
    onEscape: () => {
      if (presentationActive) onStopPresentation?.();
      closeView(true);
    }
  });

  const stopPresentation = () => {
    onStopPresentation?.();
    closeView(true);
  };

  const renderOptionsMenu = () => (
    createPortal(
      <ContextMenuSurface
        ref={menuRef}
        id="board-view-menu"
        aria-label="View options"
        className="mila-board-view-menu fixed w-72.5 max-w-[var(--mila-popup-max-width)] overflow-y-auto"
        style={{ zIndex: 'var(--z-float)', maxHeight: 'var(--mila-popup-max-height)' }}
        onKeyDown={menuKeyDown}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <section aria-label="Zoom" className="mila-board-view-section mila-board-view-zoom">
          <h2>Zoom</h2>
          <p role="note">Tip: hold Ctrl and use the mouse wheel<br />to zoom.</p>
          <div className="mila-board-view-zoom-row">
            <ContextMenuRow disabled={disabled || !onZoomOut} aria-label="Zoom out" onClick={zoomOut}>
              <Minus size={ICON_SIZE.md} />
            </ContextMenuRow>
            <ZoomSlider scale={scale} minScale={zoomMinimum} disabled={disabled || !onSetZoomPercent} onSetZoomPercent={onSetZoomPercent} />
            <ContextMenuRow disabled={disabled || !onZoomIn} aria-label="Zoom in" onClick={zoomIn}>
              <Plus size={ICON_SIZE.md} />
            </ContextMenuRow>
          </div>
          <div className="mila-board-view-zoom-actions">
            <ContextMenuRow className="mila-board-view-primary" disabled={disabled || !onResetZoom || (!isFitView && zoomPercent === '100%')} onClick={resetZoom}>
              Reset to 100%
            </ContextMenuRow>
            <ContextMenuRow className="mila-board-view-primary" disabled={disabled || !onFitContent || isFitView} onClick={fitToContent}>
              <Maximize size={ICON_SIZE.md} aria-hidden="true" />
              Scale to fit
            </ContextMenuRow>
          </div>
        </section>
        <ContextMenuDivider margin={0} />
        <section className="mila-board-view-section mila-board-view-presentation" aria-label="Presentation mode">
          <h2>Presentation mode</h2>
          <p>Go full-screen &amp; hide toolbar, dot grid etc.</p>
          {presentationActive ? (
            <ContextMenuRow className="mila-board-view-primary mila-board-view-present" onClick={stopPresentation} aria-label="Stop presenting">
              <span className="w-4 text-center" aria-hidden="true">■</span>
              <span>Stop presenting</span>
              <span className="ml-auto text-ui-xs opacity-60">Esc</span>
            </ContextMenuRow>
          ) : (
            <ContextMenuRow className="mila-board-view-primary mila-board-view-present" disabled={disabled || !onStartPresentation} onClick={(event: any) => {
              if (disabled || !onStartPresentation) return;
              // Keep the fullscreen request in the click handler to retain user activation.
              onStartPresentation(event);
            }} aria-label="Present">
              <span className="w-4 text-center" aria-hidden="true">▶</span>
              <span>Present</span>
            </ContextMenuRow>
          )}
          <PresentationOption label="Focus on selected cards" checked={presentationSettings.focusSelected === true} disabled={disabled || !onUpdatePresentationSetting} onChange={(value: any) => onUpdatePresentationSetting?.('focusSelected', value)} />
          <PresentationOption label="Hide comments" checked={presentationSettings.hideComments === true} disabled={disabled || !onUpdatePresentationSetting} onChange={(value: any) => onUpdatePresentationSetting?.('hideComments', value)} />
          <PresentationOption label="Prevent editing" checked={presentationSettings.preventEditing === true} disabled={disabled || !onUpdatePresentationSetting} onChange={(value: any) => onUpdatePresentationSetting?.('preventEditing', value)} />
        </section>
      </ContextMenuSurface>,
      document.body
    )
  );
  const renderHeaderActions = () => (
    <div className="mila-board-header-actions flex min-w-max items-center justify-self-end gap-1.5">
      {onShare && !presentationActive && (
        <button
          type="button"
          onClick={onShare}
          className="mila-board-header-share flex h-6 items-center gap-2 rounded text-ui-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-current"
        >
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-share-icon text-share-icon-glyph">
            <UserPlus size={ICON_SIZE.sm} />
          </span>
          <span>Share</span>
        </button>
      )}
      {exportAction && <div className="mila-board-header-export">{exportAction}</div>}
      <div className="mila-board-header-view relative flex items-center gap-1">
        {Math.round(scale * 100) !== 100 && (
          <span className="mila-board-header-zoom min-w-10 text-right text-ui-sm tabular-nums opacity-75" aria-label={`Zoom ${zoomPercent}`}>
            {zoomPercent}
          </span>
        )}
        <button
          ref={triggerRef}
          type="button"
          aria-haspopup="menu"
          aria-expanded={isViewOpen}
          aria-controls="board-view-menu"
          aria-label={`View options, zoom ${zoomPercent}`}
          disabled={disabled && !presentationActive}
          className="flex h-8 items-center gap-1 rounded px-2 text-ui-sm hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-current disabled:cursor-not-allowed disabled:opacity-50"
          onClick={() => setIsViewOpen((open) => !open)}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' && !isViewOpen) {
              event.preventDefault();
              setIsViewOpen(true);
            }
          }}
        >
          <span>View</span>
          <span aria-hidden="true">⌄</span>
        </button>
      </div>
    </div>
  );

  const viewMenu = isViewOpen && typeof document !== 'undefined' ? renderOptionsMenu() : null;

  return (
    <header
      className="mila-board-header relative z-sticky grid w-full shrink-0 items-center gap-2 px-3"
      style={{ height: uiPx(46), backgroundColor, color: 'var(--mila-topbar-crumb)', boxShadow: '0 1px 0 var(--mila-topbar-shadow)' }}
    >
      <div className="mila-board-header-save text-ui-sm" style={{ lineHeight: uiPx(14) }}>
        <span role="status" className="sr-only">{saveVisible ? saveLabel : ''}</span>
        <span aria-hidden="true" className="mila-board-save-feedback" style={{
          color: saveSettled ? 'var(--mila-text-muted-ink)' : 'var(--mila-text-heading)',
          opacity: saveVisible ? (saveSettled ? 0.85 : 1) : 0
        }}>{saveLabel}</span>
      </div>
      <div className="mila-board-header-title flex min-w-0 items-center gap-2 text-left font-semibold">
        <BoardHeaderTitle title={title} renameTriggerRef={renameTitleTriggerRef} onEditingChange={onTitleEditingChange} onRename={onRenameTitle} />
        {isTemplate && <span className="shrink-0 rounded-full border border-current/20 px-1.5 py-0.5 text-ui-2xs font-medium opacity-70">Template</span>}
      </div>

      {renderHeaderActions()}

      {viewMenu}
    </header>
  );
}

const VIEW_ZOOM_MAX = 300;
function ZoomSlider({ scale, minScale = 0.4, disabled, onSetZoomPercent }: any) {
  const trackRef = useRef(null);
  const handleRef = useRef<any>(null);
  const dragRef = useRef<any>(null);
  const position = getZoomSliderPosition(scale, minScale);
  const minPercent = minScale * 100;
  const scalePercent = scale * 100;
  const zoomPercent = Math.round(scalePercent);

  const setFromPointer = (clientX: any, pointerOffset: any) => {
    const track: any = trackRef.current;
    const handle: any = handleRef.current;
    if (!track || !handle || disabled) return;
    const trackRect = track.getBoundingClientRect();
    const handleWidth = handle.getBoundingClientRect().width;
    const travel = Math.max(0, trackRect.width - handleWidth);
    const left = Math.max(0, Math.min(travel, clientX - trackRect.left - pointerOffset));
    const nextPosition = travel === 0 ? 0 : left / travel;
    onSetZoomPercent(getZoomSliderScale(nextPosition, minScale) * 100);
  };

  const handleTrackPointerDown = (event: any) => {
    if (disabled || event.button !== 0 || event.target instanceof Element && event.target.closest('[role="slider"]')) return;
    event.preventDefault();
    const handleWidth = handleRef.current?.getBoundingClientRect().width || 0;
    setFromPointer(event.clientX, handleWidth / 2);
    handleRef.current?.focus({ preventScroll: true });
  };

  const handlePointerDown = (event: any) => {
    if (disabled || event.button !== 0) return;
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    dragRef.current = { pointerId: event.pointerId, offset: event.clientX - rect.left };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.currentTarget.focus({ preventScroll: true });
  };

  const handlePointerMove = (event: any) => {
    const drag: any = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    setFromPointer(event.clientX, drag.offset);
  };

  const handlePointerEnd = (event: any) => {
    if (dragRef.current?.pointerId === event.pointerId) dragRef.current = null;
  };

  const handleKeyDown = (event: any) => {
    let nextPercent = null;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') nextPercent = Math.max(minPercent, scalePercent - 1);
    else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') nextPercent = Math.min(VIEW_ZOOM_MAX, scalePercent + 1);
    else if (event.key === 'PageDown') nextPercent = Math.max(minPercent, scalePercent - 10);
    else if (event.key === 'PageUp') nextPercent = Math.min(VIEW_ZOOM_MAX, scalePercent + 10);
    else if (event.key === 'Home') nextPercent = minPercent;
    else if (event.key === 'End') nextPercent = VIEW_ZOOM_MAX;
    if (nextPercent === null || disabled) return;
    event.preventDefault();
    event.stopPropagation();
    onSetZoomPercent(nextPercent);
  };

  return (
    <div
      ref={trackRef}
      role="group"
      aria-label="Zoom level"
      className="mila-board-view-zoom-slider relative min-w-0 flex-1 touch-none select-none"
      onPointerDown={handleTrackPointerDown}
    >
      <span aria-hidden="true" className="absolute left-0 right-0 rounded-full" style={{ top: '50%', height: uiPx(5), transform: 'translateY(-50%)', backgroundColor: 'var(--mila-ctx-border)' }} />
      <span aria-hidden="true" className="absolute rounded-full" style={{ left: '50%', top: '50%', width: uiPx(5), height: uiPx(5), transform: 'translate(-50%, -50%)', backgroundColor: 'var(--mila-ctx-text)' }} />
      <div className="mila-board-view-zoom-travel absolute left-0 top-0 h-full">
        <button
          ref={handleRef}
          type="button"
          role="slider"
          tabIndex={0}
          aria-label="Zoom"
          aria-orientation="horizontal"
          aria-valuemin={minPercent}
          aria-valuemax={VIEW_ZOOM_MAX}
          aria-valuenow={scalePercent}
          aria-valuetext={`${zoomPercent}%`}
          disabled={disabled}
          className="mila-board-view-zoom-thumb mila-context-menu-row absolute top-0 flex touch-none items-center justify-center rounded-ui-lg border text-center tabular-nums focus-visible:outline focus-visible:outline-2 focus-visible:outline-current disabled:cursor-not-allowed disabled:opacity-50"
          style={{ left: `${position * 100}%` }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          onLostPointerCapture={handlePointerEnd}
          onKeyDown={handleKeyDown}
        >
          {zoomPercent}%
        </button>
      </div>
    </div>
  );
}

function PresentationOption({ label, checked, disabled, onChange }: any) {
  return (
    <ContextMenuRow
      role="menuitemcheckbox"
      aria-label={label}
      aria-checked={checked}
      disabled={disabled}
      onClick={() => { if (!disabled) onChange(!checked); }}
      className="h-5 justify-between text-ui-xs"
    >
      <span>{label}</span>
      <ToggleIndicator checked={checked} compact />
    </ContextMenuRow>
  );
}
