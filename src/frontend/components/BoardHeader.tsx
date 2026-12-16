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
import BoardExportMenu from '../features/exports/BoardExportMenu';
import BoardHeaderTitle from './BoardHeaderTitle';
import { getZoomSliderPosition, getZoomSliderScale } from '../features/canvas/authenticatedZoom';
import { uiPx } from '../lib/uiScale';
import { ICON_SIZE } from '../lib/uiScale';

const getSaveIndicatorOpacity = ({ visible, settled }: { visible: boolean; settled: boolean }) => {
  if (!visible) return 0;
  return settled ? 0.85 : 1;
};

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
  onShare,
  onExport,
  exportBusy = false,
  exportAttachmentCount = 0,
  exportError = '',
  onDismissExportError,
  exportDisabled = false,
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
  const [saveIndicator, setSaveIndicator] = useState<{ label: string; visible: boolean; settled: boolean }>({
    label: '',
    visible: false,
    settled: false
  });
  const wasSavingRef = useRef(false);
  const savingStartedAtRef = useRef(0);
  const saveTimersRef = useRef<number[]>([]);
  usePopupPosition({ open: isViewOpen, popupRef: menuRef, anchorRef: triggerRef, placement: 'bottom-end', gap: 4 });
  const zoomPercent = `${Math.round(scale * 100)}%`;
  const isFitView = viewMode === 'fit';

  useEffect(() => {
    const clearPendingTimers = () => {
      for (const id of saveTimersRef.current) window.clearTimeout(id);
      saveTimersRef.current = [];
    };

    if (saveStatus === 'saving') {
      clearPendingTimers();
      if (!wasSavingRef.current) {
        wasSavingRef.current = true;
        savingStartedAtRef.current = Date.now();
      }
      const frame = requestAnimationFrame(() => {
        setSaveIndicator({ label: 'Saving…', visible: true, settled: false });
      });
      return () => cancelAnimationFrame(frame);
    }

    if (saveStatus === 'saved' && wasSavingRef.current) {
      wasSavingRef.current = false;
      clearPendingTimers();
      const elapsed = Date.now() - savingStartedAtRef.current;
      const minSavingRemaining = Math.max(0, 900 - elapsed);
      const ensureSavingVisible = window.setTimeout(() => {
        setSaveIndicator((current) => current.visible ? current : { label: 'Saving…', visible: true, settled: false });
      }, 0);
      const toSavedTimer = window.setTimeout(() => {
        setSaveIndicator({ label: 'Saved', visible: true, settled: true });
      }, minSavingRemaining);
      const fadeOutTimer = window.setTimeout(() => {
        setSaveIndicator((current) => ({ ...current, visible: false }));
      }, minSavingRemaining + 4000);
      saveTimersRef.current = [ensureSavingVisible, toSavedTimer, fadeOutTimer];
      return undefined;
    }

    return undefined;
  }, [saveStatus]);

  useEffect(() => () => {
    for (const id of saveTimersRef.current) window.clearTimeout(id);
    saveTimersRef.current = [];
  }, []);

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
  };

  const closeView = (restoreFocus = false) => {
    setIsViewOpen(false);
    if (restoreFocus) requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }));
  };

  const zoomSectionStyle = { marginInline: uiPx(18) };
  const zoomActionStyle = {
    width: `calc(100% - ${uiPx(36)})`,
    height: uiPx(30),
    marginTop: uiPx(6),
    marginInline: uiPx(18),
    padding: 0,
    justifyContent: 'center',
    fontSize: uiPx(12)
  };
  const compactZoomButtonStyle = {
    width: uiPx(35),
    height: uiPx(35),
    flex: '0 0 auto',
    padding: 0,
    justifyContent: 'center'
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
        className="fixed w-72.5 max-w-[var(--mila-popup-max-width)] overflow-y-auto"
        style={{ zIndex: 'var(--z-float)', maxHeight: 'var(--mila-popup-max-height)' }}
        onKeyDown={menuKeyDown}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <section aria-label="Zoom" className="pb-2 pt-1">
          <h2 className="font-semibold" style={{ ...zoomSectionStyle, marginTop: uiPx(7), fontSize: uiPx(14), lineHeight: uiPx(20) }}>Zoom</h2>
          <div role="note" className="opacity-70" style={{ ...zoomSectionStyle, marginTop: uiPx(7), fontSize: uiPx(12), lineHeight: uiPx(16) }}>
            Tip: hold ctrl and use mouse wheel to zoom
          </div>
          <div className="flex items-center justify-between" style={{ ...zoomSectionStyle, marginTop: uiPx(14) }}>
            <ContextMenuRow disabled={disabled || !onZoomOut} aria-label="Zoom out" style={compactZoomButtonStyle} onClick={zoomOut}>
              <Minus size={ICON_SIZE.md} />
            </ContextMenuRow>
            <ZoomSlider scale={scale} minScale={zoomMinimum} disabled={disabled || !onSetZoomPercent} onSetZoomPercent={onSetZoomPercent} />
            <ContextMenuRow disabled={disabled || !onZoomIn} aria-label="Zoom in" style={compactZoomButtonStyle} onClick={zoomIn}>
              <Plus size={ICON_SIZE.md} />
            </ContextMenuRow>
          </div>
          <ContextMenuRow disabled={disabled || (isFitView ? !onFitContent : !onSetZoomPercent || scale === 1)}
            style={zoomActionStyle} onClick={() => { if (isFitView) fitToContent(); else onSetZoomPercent?.(100); }}>
            Reset to 100%
          </ContextMenuRow>
          <ContextMenuRow disabled={disabled || !onFitContent || isFitView} style={zoomActionStyle} onClick={fitToContent}>
            <Maximize size={ICON_SIZE.md} /> Scale to fit
          </ContextMenuRow>
        </section>
        <ContextMenuDivider margin={4} />
        <div className="pb-1 pt-2 text-ui-xs font-semibold uppercase tracking-wide opacity-65" style={zoomSectionStyle}>Presentation mode</div>
        <p className="pb-2 text-ui-xs opacity-70" style={zoomSectionStyle}>Go full-screen and hide the toolbar and dot grid.</p>
        {presentationActive ? (
          <ContextMenuRow onClick={stopPresentation} aria-label="Stop presenting">
            <span className="w-4 text-center" aria-hidden="true">■</span>
            <span>Stop presenting</span>
            <span className="ml-auto text-ui-xs opacity-60">Esc</span>
          </ContextMenuRow>
        ) : (
          <ContextMenuRow disabled={disabled || !onStartPresentation} onClick={(event: any) => {
            if (disabled || !onStartPresentation) return;
            // Keep this call in the click stack so browser fullscreen retains
            // the user activation required by the platform.
            onStartPresentation(event);
          }} aria-label="Present">
            <span className="w-4 text-center" aria-hidden="true">▶</span>
            <span>Present</span>
          </ContextMenuRow>
        )}
        <PresentationOption label="Focus on selected cards" checked={presentationSettings.focusSelected === true} disabled={disabled || !onUpdatePresentationSetting} onChange={(value: any) => onUpdatePresentationSetting?.('focusSelected', value)} />
        <PresentationOption label="Hide comments" checked={presentationSettings.hideComments === true} disabled={disabled || !onUpdatePresentationSetting} onChange={(value: any) => onUpdatePresentationSetting?.('hideComments', value)} />
        <PresentationOption label="Prevent editing" checked={presentationSettings.preventEditing === true} disabled={disabled || !onUpdatePresentationSetting} onChange={(value: any) => onUpdatePresentationSetting?.('preventEditing', value)} />
      </ContextMenuSurface>,
      document.body
    )
  );
  const renderHeaderActions = () => (
    <div className="col-start-2 row-start-1 flex min-w-max items-center justify-self-end gap-1.5 min-[700px]:col-start-3">
      {onShare && !presentationActive && (
        <button
          type="button"
          onClick={onShare}
          className="flex h-6 items-center gap-2 rounded text-ui-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-current"
        >
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-share-icon text-share-icon-glyph">
            <UserPlus size={ICON_SIZE.sm} />
          </span>
          <span>Share</span>
        </button>
      )}
      {onExport && !presentationActive && <BoardExportMenu onExport={onExport} busy={exportBusy} error={exportError} onDismissError={onDismissExportError} disabled={exportDisabled} attachmentCount={exportAttachmentCount} />}
      <div className="relative flex items-center gap-1">
        {Math.round(scale * 100) !== 100 && (
          <span className="min-w-10 text-right text-ui-sm tabular-nums opacity-75" aria-label={`Zoom ${zoomPercent}`}>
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
      className="mila-board-header relative z-sticky grid w-full shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-3"
      style={{ height: uiPx(46), backgroundColor, color: 'var(--mila-topbar-crumb)', boxShadow: '0 1px 0 var(--mila-topbar-shadow)' }}
    >
      <div
        role="status"
        aria-live="polite"
        className="hidden text-ui-sm min-[700px]:col-start-1 min-[700px]:row-start-1 min-[700px]:block"
        style={{
          alignSelf: 'center',
          paddingLeft: uiPx(6),
          lineHeight: uiPx(14),
          color: saveIndicator.settled ? 'var(--mila-text-muted-ink)' : 'var(--mila-text-heading)',
          opacity: getSaveIndicatorOpacity(saveIndicator),
          transition: 'opacity var(--mila-duration-normal) ease-out, color var(--mila-duration-normal) ease-out'
        }}
      >
        {saveIndicator.label}
      </div>
      <div className="mila-board-header-title col-start-1 row-start-1 flex min-w-0 items-center gap-2 truncate text-left text-header-title font-semibold min-[700px]:col-start-2 min-[700px]:justify-center min-[700px]:text-center">
        <BoardHeaderTitle title={title} renameTriggerRef={renameTitleTriggerRef} onEditingChange={onTitleEditingChange} onRename={onRenameTitle} />
        {isTemplate && <span className="shrink-0 rounded-full border border-current/20 px-1.5 py-0.5 text-ui-2xs font-medium opacity-70">Template</span>}
      </div>

      {renderHeaderActions()}

      {viewMenu}
    </header>
  );
}

const VIEW_ZOOM_MAX = 300;
const ZOOM_SLIDER_WIDTH = 159.53125;
const ZOOM_HANDLE_WIDTH = 62.5;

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
      className="relative shrink-0"
      style={{ width: uiPx(ZOOM_SLIDER_WIDTH), height: uiPx(35), touchAction: 'none', userSelect: 'none' }}
      onPointerDown={handleTrackPointerDown}
    >
      <span aria-hidden="true" className="absolute left-0 right-0 rounded-full" style={{ top: '50%', height: uiPx(5), transform: 'translateY(-50%)', backgroundColor: 'var(--mila-ctx-border)' }} />
      <span aria-hidden="true" className="absolute rounded-full" style={{ left: '50%', top: '50%', width: uiPx(5), height: uiPx(5), transform: 'translate(-50%, -50%)', backgroundColor: 'var(--mila-ctx-text)' }} />
      <div className="absolute left-0 top-0 h-full" style={{ width: `calc(100% - ${uiPx(ZOOM_HANDLE_WIDTH)})` }}>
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
          className="mila-context-menu-row absolute top-0 flex items-center justify-center rounded-ui-lg border text-center tabular-nums focus-visible:outline focus-visible:outline-2 focus-visible:outline-current disabled:cursor-not-allowed disabled:opacity-50"
          style={{ left: `${position * 100}%`, width: uiPx(ZOOM_HANDLE_WIDTH), height: uiPx(35), padding: 0, borderColor: 'var(--mila-ctx-border)', backgroundColor: 'var(--mila-ctx-bg)', fontSize: uiPx(12), touchAction: 'none', userSelect: 'none' }}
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
