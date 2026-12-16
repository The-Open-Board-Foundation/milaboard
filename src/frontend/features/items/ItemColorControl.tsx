import { useNoteToolbarPopup } from '../notes/noteToolbarPopups';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@the-open-board-foundation/milaboard-design/react';
import { ITEM_ACCENT_PRESETS, getColumnBackgroundColor, getItemAccentColor, getNoteBackgroundColor } from '../../../shared/domain/itemColor';
import { isValidBoardColorPalette } from '../../../shared/domain/boardDefaultColorPalette';
import ContextMenuSurface from '../../components/ContextMenuSurface';
import { useAnchoredPopupPosition } from '../../hooks/useAnchoredPopupPosition';

const COLOR_WHEEL_BG = 'conic-gradient(from 0deg, #ff3b30, #ffcc00, #34c759, #00c7be, #007aff, #af52de, #ff2d55, #ff3b30)';

const isWithin = (element: any, target: any) => target instanceof Node && element?.contains(target);
const stopColorMenuKeyPropagation = (event: any) => {
  const key = event.key.toLowerCase();
  if ((event.metaKey || event.ctrlKey) && ['z', 'y'].includes(key)) return;
  event.stopPropagation();
};

export default function ItemColorControl({ type = 'note', supportsBackground = type === 'note', backgroundColor, backgroundMixed = false, accentColor, accentMixed = false, suggestedColors = [], onBackgroundChange, onAccentChange }: any) {
  const [open, setOpen] = useState(false);
  const popupId = useId();
  const focusChoiceRef = useRef(false);
  const { open: claimPopup, close: releasePopup } = useNoteToolbarPopup();
  const [mode, setMode] = useState(type === 'todo' ? 'accent' : 'background');
  const openRef = useRef(false);
  const anchorRef = useRef<any>(null);
  const surfaceRef = useRef(null);
  const firstChoiceRef = useRef<any>(null);
  const safeBackground = type === 'column' ? getColumnBackgroundColor(backgroundColor) : getNoteBackgroundColor(backgroundColor);
  const safeAccent = getItemAccentColor(accentColor);
  const accentOnly = !supportsBackground;
  const paletteClass = accentOnly ? 'mila-item-accent-grid' : 'grid grid-cols-5 gap-2.5';
  const safeMode = supportsBackground ? mode : 'accent';
  const supportsTransparent = type !== 'column';
  const defaultBackgroundVar = type === 'column' ? 'var(--mila-column-bg)' : 'var(--mila-card-bg)';
  const hasAnyColor = Boolean(safeAccent || (safeBackground !== null && safeBackground !== undefined));
  const hasMixedColors = backgroundMixed || accentMixed;
  const safeSuggestedColors = isValidBoardColorPalette(suggestedColors) ? suggestedColors.slice(0, 5) : [];

  const close = useCallback((restoreFocus = false) => {
    openRef.current = false;
    setOpen(false);
    releasePopup();
    if (restoreFocus) anchorRef.current?.focus({ preventScroll: true });
  }, [releasePopup]);

  useAnchoredPopupPosition(open, anchorRef, surfaceRef);

  useLayoutEffect(() => {
    if (open && focusChoiceRef.current) firstChoiceRef.current?.focus({ preventScroll: true });
    focusChoiceRef.current = false;
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event: any) => {
      if (isWithin(surfaceRef.current, event.target) || isWithin(anchorRef.current, event.target)) return;
      close();
    };
    const onFocusIn = (event: any) => {
      if (isWithin(surfaceRef.current, event.target) || isWithin(anchorRef.current, event.target)) return;
      close();
    };
    const onKeyDown = (event: any) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      event.stopPropagation();
      close(true);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [close, open]);

  const renderColorChoices = (choiceMode: any) => {
    const backgroundMode = choiceMode === 'background';
    const value = backgroundMode ? safeBackground : safeAccent;
    const change = backgroundMode ? onBackgroundChange : onAccentChange;
    const fillStyle = (color: any) => backgroundMode ? { backgroundColor: color || defaultBackgroundVar } : { backgroundColor: 'var(--mila-ctx-bg)' };
    const isPresetSelected = (color: any) => value?.toLowerCase() === color.toLowerCase();
    const selectedRingClass = 'ring-2 ring-[var(--mila-ctx-text)] ring-offset-2 ring-offset-[var(--mila-ctx-bg)]';
    return (
      <>
          <div className={paletteClass} aria-label={backgroundMode ? (type === 'column' ? 'Column backgrounds' : 'Note backgrounds') : 'Item accent colors'}>
            {backgroundMode && <button ref={firstChoiceRef} type="button" aria-label="Default color" title="Default color" aria-pressed={value == null}
              className={`relative h-5 w-6 overflow-hidden rounded-ui-xs border focus-visible:outline focus-visible:outline-2 ${value == null ? selectedRingClass : ''}`}
              style={{ backgroundColor: defaultBackgroundVar, borderColor: 'var(--mila-ctx-border)' }}
              onPointerDown={event => { event.preventDefault(); event.stopPropagation(); }} onClick={() => change?.(null)} />}
            {!backgroundMode && <button ref={firstChoiceRef} type="button" aria-label="No color" title="No color" aria-pressed={value == null}
              className={`relative flex h-5 w-6 items-center justify-center overflow-hidden rounded-ui-xs border focus-visible:outline focus-visible:outline-2 ${value == null ? selectedRingClass : ''}`}
              style={{ backgroundColor: 'var(--mila-ctx-bg)', borderColor: 'var(--mila-ctx-border)' }}
              onPointerDown={event => { event.preventDefault(); event.stopPropagation(); }} onClick={() => change?.(null)}>
              <span aria-hidden="true" className="h-[1.5px] w-7 rotate-[-38deg]" style={{ backgroundColor: '#e53935' }} />
            </button>}
            {ITEM_ACCENT_PRESETS.map(preset => (
              <button key={preset.name} type="button" aria-label={preset.name} title={preset.name}
                aria-pressed={isPresetSelected(preset.value)}
                className={`relative h-5 w-6 overflow-hidden rounded-ui-xs border focus-visible:outline focus-visible:outline-2 ${isPresetSelected(preset.value) ? selectedRingClass : ''}`}
                style={{ ...fillStyle(preset.value), borderColor: 'var(--mila-ctx-border)' }}
                onPointerDown={event => { event.preventDefault(); event.stopPropagation(); }} onClick={() => change?.(preset.value)}>
                {!backgroundMode && <span aria-hidden="true" className="absolute left-0 right-0 top-0 h-1.25" style={{ backgroundColor: preset.value }} />}
              </button>
            ))}
            {backgroundMode && supportsTransparent && <button type="button" aria-label="Transparent" title="Transparent" aria-pressed={value === 'transparent'}
              className={`relative flex h-5 w-6 items-center justify-center overflow-hidden rounded-ui-xs border focus-visible:outline focus-visible:outline-2 ${value === 'transparent' ? selectedRingClass : ''}`}
              style={{ backgroundColor: 'var(--mila-ctx-bg)', borderColor: 'var(--mila-ctx-border)' }}
              onPointerDown={event => { event.preventDefault(); event.stopPropagation(); }} onClick={() => change?.('transparent')}>
              <span aria-hidden="true" className="h-[1.5px] w-7 rotate-[-38deg]" style={{ backgroundColor: '#e53935' }} />
            </button>}
          </div>
          {(accentOnly || safeSuggestedColors.length > 0) && <div className={accentOnly ? 'mila-item-accent-divider' : 'my-3.5 h-px'} style={{ backgroundColor: 'var(--mila-ctx-divider)' }} />}
          {safeSuggestedColors.length > 0 && <>
              <div className={paletteClass} aria-label="Board suggested colors">
                {safeSuggestedColors.map((color: any, index: any) => (
                  <button key={`${color}-${index}`} type="button" aria-label={`Board color ${color}`} title={color}
                    aria-pressed={isPresetSelected(color)}
                    className={`relative h-5 w-6 overflow-hidden rounded-ui-xs border focus-visible:outline focus-visible:outline-2 ${isPresetSelected(color) ? selectedRingClass : ''}`}
                    style={{ ...fillStyle(color), borderColor: 'var(--mila-ctx-border)' }}
                    onPointerDown={event => { event.preventDefault(); event.stopPropagation(); }} onClick={() => change?.(color)}>
                    {!backgroundMode && <span aria-hidden="true" className="absolute left-0 right-0 top-0 h-1.25" style={{ backgroundColor: color }} />}
                  </button>
                ))}
              </div>
          </>}
                <label className={`relative flex w-full cursor-pointer items-center justify-center gap-2 rounded-ui-sm border text-xs hover:bg-black/10 focus-within:outline focus-within:outline-2 ${accentOnly ? safeSuggestedColors.length ? 'mt-5 h-8' : 'h-8' : 'mt-4 h-9'}`}
                  style={{ borderColor: 'var(--mila-ctx-border)' }}>
                  <span aria-hidden="true" className="relative flex h-4 w-4 shrink-0 items-center justify-center rounded-full" style={{ background: COLOR_WHEEL_BG }}>
                    <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: 'var(--mila-ctx-bg)' }} />
                  </span>
                  <span>Custom color…</span>
                  <input type="color" aria-label={`Choose custom ${backgroundMode ? 'background' : 'accent'} color`} value={getItemAccentColor(value) || '#ffffff'}
                    className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                    onPointerDown={event => event.stopPropagation()} onChange={event => change?.(event.currentTarget.value)} />
                </label>
              </>
              );
  };

  const renderTrigger = () => {
    const swatchBg = safeBackground && safeBackground !== 'transparent' ? safeBackground : defaultBackgroundVar;

    return (
      <button ref={anchorRef} type="button" data-note-toolbar aria-label="Item color" aria-describedby={hasMixedColors ? 'item-color-mixed-description' : undefined} title="Color"
        aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? popupId : undefined} aria-pressed={Boolean(hasAnyColor || open)}
        className="mila-link-toolbar-control flex w-full shrink-0 cursor-pointer flex-col items-center text-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-edge-focus"
        onPointerDown={event => event.preventDefault()} onKeyDown={stopColorMenuKeyPropagation}
        onClick={event => {
          anchorRef.current = event.currentTarget;
          if (openRef.current) close();
          else if (claimPopup(() => close())) {
            openRef.current = true;
            focusChoiceRef.current = event.detail === 0;
            setOpen(true);
          }
        }}>
          <span className="mila-link-toolbar-control-icon mila-toolbar-icon flex items-center justify-center">
            <span className="relative flex h-5 w-5 items-center justify-center overflow-hidden rounded-ui-xs border"
              style={{ backgroundColor: safeBackground === 'transparent' ? 'var(--mila-ctx-bg)' : swatchBg, borderColor: 'var(--mila-ctx-border)' }}>
              {safeBackground === 'transparent' && <span aria-hidden="true" className="h-[1.5px] w-6 rotate-[-38deg]" style={{ backgroundColor: '#e53935' }} />}
              {safeAccent && <span aria-hidden="true" className="absolute left-0 right-0 top-0 h-1" style={{ backgroundColor: safeAccent }} />}
            </span>
          </span>
          <span className="mila-link-toolbar-control-label mila-toolbar-label select-none">Color</span>
      </button>
    );
  };

  const renderPopup = () => open && createPortal(
    <ContextMenuSurface ref={surfaceRef} id={popupId} role="dialog" aria-label="Item color"
      data-note-toolbar className={`fixed z-popover ${supportsBackground ? 'w-56 p-4' : 'mila-item-accent-picker'} shadow-lg`} style={{ top: 8, left: 72 }}
      onPointerDown={event => event.stopPropagation()} onKeyDown={stopColorMenuKeyPropagation}>
        {supportsBackground && <div className="mb-3.5 grid grid-cols-2 gap-1.5">
          {(['background', 'accent'] as const).map(tab => {
            const active = mode === tab;
            return <Button key={tab} variant="ghost" size="small" type="button" aria-pressed={active}
              className={`flex flex-col items-center justify-center gap-1.5 rounded-ui-sm px-2 py-2.5 text-xs transition-colors ${active ? 'font-medium opacity-100' : 'opacity-55 hover:opacity-85'}`}
              style={{ backgroundColor: active ? 'var(--mila-ctx-hover)' : 'transparent' }}
              onPointerDown={event => { event.preventDefault(); event.stopPropagation(); }} onClick={() => setMode(tab)}>
              {tab === 'background'
                ? <span aria-hidden="true" className="block h-3.5 w-5 rounded-ui-xs bg-current" />
                : <span aria-hidden="true" className="relative block h-3.5 w-5 overflow-hidden rounded-ui-xs border border-current">
                  <span className="absolute left-0 right-0 top-0 h-1 bg-current" />
                </span>}
              <span>{tab === 'background' ? 'Background' : 'Top strip'}</span>
            </Button>;
          })}
        </div>}
        {renderColorChoices(safeMode)}
      </ContextMenuSurface>,
    document.body
  );

  return (
    <>
      {hasMixedColors && <span id="item-color-mixed-description" className="sr-only">Colors differ. The picker shows the first selected card.</span>}
      {renderTrigger()}
      {renderPopup()}
    </>
  );
}
