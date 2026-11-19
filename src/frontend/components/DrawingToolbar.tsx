import { useCallback, useEffect, useRef } from 'react';
import { Eraser, MousePointer2, Pen, Redo2, Undo2 } from 'lucide-react';
import { ICON_SIZE } from '../lib/uiScale';

const BRUSH_COLORS = ['#334155', '#bbbec3', '#62dbc8', '#7cd651', '#d58558', '#ffd14d', '#ff8d48', '#ff5757', '#ff6ed4', '#ad6fff', '#4ebafd', '#5882f8'];
const BRUSH_SIZES = [4, 8, 16, 32];

function DrawingOptionPopover({ id, label, disabled, className = '', children, summary, open, setOpen, popoverClassName = '' }: any) {
  const triggerRef = useRef<any>(null);
  const containerRef = useRef<any>(null);
  useEffect(() => {
    if (!open) return;
    const onOutsidePointerDown = (event: any) => {
      if (!containerRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', onOutsidePointerDown, true);
    return () => document.removeEventListener('pointerdown', onOutsidePointerDown, true);
  }, [open, setOpen]);

  const close = (restoreFocus = false) => {
    if (!open) return;
    setOpen(false);
    if (restoreFocus) requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }));
  };

  return (
    <div
      className={`relative group flex items-center justify-center rounded cursor-pointer ${disabled ? 'opacity-50' : 'hover:bg-menu-hover'} ${className}`}
      ref={containerRef}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) close();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          event.preventDefault();
          event.stopPropagation();
          close(true);
        }
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={label}
        aria-expanded={open}
        aria-controls={id}
        className="flex items-center justify-center rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
        onClick={() => setOpen(!open)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && !open && !disabled) {
            event.preventDefault();
            event.stopPropagation();
            setOpen(true);
            requestAnimationFrame(() => {
              const firstOption = document.getElementById(id)?.querySelector('button:not(:disabled)');
              if (firstOption instanceof HTMLElement) firstOption.focus();
            });
          }
        }}
      >
        {summary}
      </button>
      <div className="absolute bottom-full left-0 h-4 w-full bg-transparent" />
      <div
        id={id}
        role="group"
        aria-label={label}
        hidden={!open}
        className={popoverClassName || "absolute bottom-[calc(100%+4px)] left-1/2 z-raised mb-1 flex -translate-x-1/2 flex-col rounded-lg border border-menu-border bg-menu shadow-xl"}
      >
        {children}
      </div>
    </div>
  );
}

export default function DrawingToolbar({
  drawingMode,
  setDrawingMode,
  brushSettings,
  suggestedColors = [],
  setBrushSettings,
  getAdaptiveColor,
  canUndo = false,
  canRedo = false,
  hidden = false,
  onUndo,
  onRedo,
  onDiscard,
  onSave
}: any) {
  const customColorInput = useRef<any>(null);
  const pendingCustomColor = useRef<any>(null);
  const commitCustomColor = useCallback(() => {
    const color = pendingCustomColor.current;
    if (!color) return;
    pendingCustomColor.current = null;
    setBrushSettings((current: any) => ({ ...current, color, previousColor: current.color }), 'color');
    setDrawingMode((current: any) => current ? { ...current, customColorPreview: null } : current);
  }, [setBrushSettings, setDrawingMode]);
  useEffect(() => {
    for (const type of ['pointerdown', 'mousedown', 'keydown']) document.addEventListener(type, commitCustomColor, true);
    return () => {
      for (const type of ['pointerdown', 'mousedown', 'keydown']) document.removeEventListener(type, commitCustomColor, true);
    };
  }, [commitCustomColor]);
  const weightDisabled = drawingMode.tool !== 'pen';
  const optionsDisabled = drawingMode.tool !== 'pen' && !(drawingMode.tool === 'select' && drawingMode.selectedStrokeIds?.length);

  return (
    <div className="mila-drawing-toolbar" data-drawing-hidden={hidden || undefined} aria-hidden={hidden || undefined} inert={hidden || undefined}>
      <input
        ref={customColorInput}
        type="color"
        aria-label="Custom drawing color"
        tabIndex={-1}
        className="mila-drawing-custom-color-input"
        value={getAdaptiveColor(drawingMode.customColorPreview || brushSettings.color)}
        onInput={event => {
          const color = event.currentTarget.value;
          pendingCustomColor.current = color;
          setDrawingMode((current: any) => current ? { ...current, customColorPreview: color } : current);
        }}
        onChange={() => {}}
        onBlur={commitCustomColor}
      />
      <button type="button" aria-label="Pen" title="Pen (D, M, B)" aria-pressed={drawingMode.tool === 'pen'} className="mila-drawing-toolbar-icon" onClick={() => setDrawingMode({ ...drawingMode, tool: 'pen', popup: null, selectedStrokeIds: [], selectionMarquee: false })}>
        <Pen size={ICON_SIZE.xl} />
      </button>

      <button type="button" aria-label="Selection tool" title="Selection tool (S, V)" aria-pressed={drawingMode.tool === 'select'} className="mila-drawing-toolbar-icon" onClick={() => setDrawingMode({ ...drawingMode, tool: 'select', popup: null })}>
        <MousePointer2 size={ICON_SIZE.xl} />
      </button>

      <button type="button" aria-label="Eraser" title="Eraser (E)" aria-pressed={drawingMode.tool === 'eraser'} className="mila-drawing-toolbar-icon" onClick={() => setDrawingMode({ ...drawingMode, tool: 'eraser', popup: null, selectedStrokeIds: [], selectionMarquee: false })}>
        <Eraser size={ICON_SIZE.xl} />
      </button>
      <span className="mila-drawing-toolbar-divider" aria-hidden="true" />

      <DrawingOptionPopover
        id="drawing-brush-color-options"
        label="Brush color"
        popoverClassName="mila-drawing-color-popup"
        open={drawingMode.popup === 'color' && !optionsDisabled}
        setOpen={(open: any) => setDrawingMode((current: any) => current ? { ...current, popup: open ? 'color' : null } : current)}
        disabled={optionsDisabled}
        className="mila-drawing-toolbar-option"
        summary={<span className="mila-drawing-toolbar-color border border-menu-border" style={{ backgroundColor: getAdaptiveColor(drawingMode.customColorPreview || brushSettings.color) }} />}
      >
        <div className="mila-drawing-color-options">
          {BRUSH_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              aria-label={`Brush color ${color}`}
              aria-pressed={brushSettings.color === color}
              disabled={optionsDisabled}
              onClick={() => {
                setBrushSettings((current: any) => ({ ...current, color, previousColor: current.color }), 'color');
                if (drawingMode.tool === 'select') setDrawingMode((current: any) => current ? { ...current, popup: null } : current);
              }}
              className="mila-drawing-color-swatch"
              style={{ backgroundColor: getAdaptiveColor(color) }}
            />
          ))}
        </div>
        {suggestedColors.length > 0 && <>
          <div className="mila-drawing-color-divider" />
          <div className="mila-drawing-color-options" role="group" aria-label="Suggested colors">
            {suggestedColors.map((color: any) => <button
              key={color}
              type="button"
              aria-label={`Brush color ${color}`}
              aria-pressed={brushSettings.color === color}
              disabled={optionsDisabled}
              className="mila-drawing-color-swatch"
              style={{ backgroundColor: getAdaptiveColor(color) }}
              onClick={() => {
                setBrushSettings((current: any) => ({ ...current, color, previousColor: current.color }), 'color');
                if (drawingMode.tool === 'select') setDrawingMode((current: any) => current ? { ...current, popup: null } : current);
              }}
            />)}
          </div>
        </>}
        <button type="button" className="mila-drawing-custom-color" disabled={optionsDisabled} onClick={() => {
          customColorInput.current?.focus();
          customColorInput.current?.click();
          setDrawingMode((current: any) => current ? { ...current, popup: null } : current);
        }}>
          <span className="whitespace-nowrap">Custom color…</span>
        </button>
      </DrawingOptionPopover>

      <DrawingOptionPopover
        id="drawing-brush-size-options"
        label="Brush size"
        popoverClassName="mila-drawing-weight-popup"
        open={drawingMode.popup === 'size' && !weightDisabled}
        setOpen={(open: any) => setDrawingMode((current: any) => current ? { ...current, popup: open ? 'size' : null } : current)}
        disabled={weightDisabled}
        className="mila-drawing-toolbar-option"
        summary={<span className="rounded-full" style={{ width: Math.min(brushSettings.size, 16), height: Math.min(brushSettings.size, 16), backgroundColor: getAdaptiveColor(brushSettings.color) }} />}
      >
        <div className="mila-drawing-weight-options">
          {BRUSH_SIZES.map((size) => (
            <button
              key={size}
              type="button"
              aria-label={`Brush size ${size}`}
              title={`Line weight (${BRUSH_SIZES.indexOf(size) + 1})`}
              aria-pressed={brushSettings.size === size}
              disabled={weightDisabled}
              onClick={() => {
                setBrushSettings((current: any) => ({ ...current, size }), 'size');
                setDrawingMode((current: any) => current ? { ...current, popup: null } : current);
              }}
              className="mila-drawing-toolbar-icon"
            >
              <span className="rounded-full" style={{ width: Math.min(size, 16), height: Math.min(size, 16), backgroundColor: getAdaptiveColor(brushSettings.color) }} />
            </button>
          ))}
        </div>
      </DrawingOptionPopover>

      <span className="mila-drawing-toolbar-divider" aria-hidden="true" />
      <button type="button" aria-label="Undo" title="Undo" disabled={!canUndo} className="mila-drawing-toolbar-icon" onClick={onUndo}>
        <Undo2 size={ICON_SIZE.xl} />
      </button>
      <button type="button" aria-label="Redo" title="Redo" disabled={!canRedo} className="mila-drawing-toolbar-icon" onClick={onRedo}>
        <Redo2 size={ICON_SIZE.xl} />
      </button>
      <span className="mila-drawing-toolbar-exit-gap" aria-hidden="true" />
      <div className="mila-drawing-toolbar-exit">
        <button type="button" className="mila-drawing-toolbar-cancel" onClick={onDiscard}>{canUndo ? 'Discard' : 'Cancel'}</button>
        <button type="button" disabled={!canUndo} className="mila-drawing-toolbar-save" onClick={onSave}>Save</button>
      </div>
    </div>
  );
}
