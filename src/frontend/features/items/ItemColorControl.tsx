import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Palette } from 'lucide-react';
import { ITEM_ACCENT_PRESETS, getItemAccentColor, getNoteBackgroundColor } from '../../../shared/domain/itemColor';
import { isValidBoardColorPalette } from '../../../shared/domain/boardDefaultColorPalette';
import ContextMenuSurface from '../../components/ContextMenuSurface';
import { useAnchoredPopupPosition } from '../../hooks/useAnchoredPopupPosition';

const isWithin = (element: any, target: any) => target instanceof Node && element?.contains(target);
const stopColorMenuKeyPropagation = (event: any) => {
  const key = event.key.toLowerCase();
  if ((event.metaKey || event.ctrlKey) && ['z', 'y'].includes(key)) return;
  event.stopPropagation();
};

export default function ItemColorControl({ type = 'note', supportsBackground = type === 'note', backgroundColor, backgroundMixed = false, accentColor, accentMixed = false, suggestedColors = [], onBackgroundChange, onAccentChange }: any) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState(type === 'todo' ? 'accent' : 'background');
  const openRef = useRef(false);
  const anchorRef = useRef<any>(null);
  const surfaceRef = useRef(null);
  const firstChoiceRef = useRef<any>(null);
  const safeBackground = getNoteBackgroundColor(backgroundColor);
  const safeAccent = getItemAccentColor(accentColor);
  const safeMode = supportsBackground ? mode : 'accent';
  const selectedValue = safeMode === 'background' ? safeBackground : safeAccent;
  const hasAnyColor = Boolean(safeAccent || (safeBackground !== null && safeBackground !== undefined));
  const hasMixedColors = backgroundMixed || accentMixed;
  const safeSuggestedColors = isValidBoardColorPalette(suggestedColors) ? suggestedColors : [];

  const close = useCallback((restoreFocus = false) => {
    openRef.current = false;
    setOpen(false);
    if (restoreFocus) requestAnimationFrame(() => anchorRef.current?.focus({ preventScroll: true }));
  }, []);

  useAnchoredPopupPosition(open, anchorRef, surfaceRef);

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
      if (event.key !== 'Escape') return;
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
    const fillStyle = (color: any) => backgroundMode ? { backgroundColor: color || 'var(--mila-card-bg)' } : { backgroundColor: 'var(--mila-ctx-bg)' };
    const isPresetSelected = (color: any) => value?.toLowerCase() === color.toLowerCase();
    return (
      <>
        <div className="grid grid-cols-5 gap-2" aria-label={backgroundMode ? 'Note backgrounds' : 'Item accent colors'}>
          {backgroundMode && <button ref={firstChoiceRef} type="button" aria-label="Default color" title="Default color" aria-pressed={value == null}
            className={`relative h-5 w-6 overflow-hidden rounded-[calc(2px*var(--mila-ui-scale))] border focus-visible:outline focus-visible:outline-2 ${value == null ? 'ring-2 ring-inset ring-[var(--mila-ctx-text)]' : ''}`}
            style={{ backgroundColor: 'var(--mila-card-bg)', borderColor: 'var(--mila-ctx-border)' }}
            onPointerDown={event => { event.preventDefault(); event.stopPropagation(); }} onClick={() => change?.(null)} />}
          {!backgroundMode && <button ref={firstChoiceRef} type="button" aria-label="No color" title="No color" aria-pressed={value == null}
            className={`relative flex h-5 w-6 items-center justify-center overflow-hidden rounded-[calc(2px*var(--mila-ui-scale))] border focus-visible:outline focus-visible:outline-2 ${value == null ? 'ring-2 ring-inset ring-[var(--mila-ctx-text)]' : ''}`}
            style={{ backgroundColor: 'var(--mila-ctx-bg)', borderColor: 'var(--mila-ctx-border)' }}
            onPointerDown={event => { event.preventDefault(); event.stopPropagation(); }} onClick={() => change?.(null)}>
            <span aria-hidden="true" className="h-px w-4 rotate-[-35deg]" style={{ backgroundColor: 'var(--mila-ctx-text)' }} />
          </button>}
          {ITEM_ACCENT_PRESETS.map(preset => (
            <button key={preset.name} type="button" aria-label={preset.name} title={preset.name}
              aria-pressed={isPresetSelected(preset.value)}
              className={`relative h-5 w-6 overflow-hidden rounded-[calc(2px*var(--mila-ui-scale))] border focus-visible:outline focus-visible:outline-2 ${isPresetSelected(preset.value) ? 'ring-2 ring-inset ring-[var(--mila-ctx-text)]' : ''}`}
              style={{ ...fillStyle(preset.value), borderColor: 'var(--mila-ctx-border)' }}
              onPointerDown={event => { event.preventDefault(); event.stopPropagation(); }} onClick={() => change?.(preset.value)}>
              {!backgroundMode && <span aria-hidden="true" className="absolute left-0 right-0 top-0 h-[calc(5px*var(--mila-ui-scale))]" style={{ backgroundColor: preset.value }} />}
            </button>
          ))}
          {backgroundMode && <button type="button" aria-label="Transparent" title="Transparent" aria-pressed={value === 'transparent'}
            className={`relative flex h-5 w-6 items-center justify-center overflow-hidden rounded-[calc(2px*var(--mila-ui-scale))] border focus-visible:outline focus-visible:outline-2 ${value === 'transparent' ? 'ring-2 ring-inset ring-[var(--mila-ctx-text)]' : ''}`}
            style={{ backgroundColor: 'var(--mila-ctx-bg)', borderColor: 'var(--mila-ctx-border)' }}
            onPointerDown={event => { event.preventDefault(); event.stopPropagation(); }} onClick={() => change?.('transparent')}>
            <span aria-hidden="true" className="h-px w-4 rotate-[-35deg]" style={{ backgroundColor: 'var(--mila-ctx-text)' }} />
          </button>}
        </div>
        {!backgroundMode && safeSuggestedColors.length > 0 && <>
          <div className="my-3 h-px" style={{ backgroundColor: 'var(--mila-ctx-divider)' }} />
          <div className="grid grid-cols-5 gap-2" aria-label="Board suggested colors">
            {safeSuggestedColors.map((color: any, index: any) => (
              <button key={`${color}-${index}`} type="button" aria-label={`Board color ${color}`} title={color}
                aria-pressed={isPresetSelected(color)}
                className={`relative h-5 w-6 overflow-hidden rounded-[calc(2px*var(--mila-ui-scale))] border focus-visible:outline focus-visible:outline-2 ${isPresetSelected(color) ? 'ring-2 ring-inset ring-[var(--mila-ctx-text)]' : ''}`}
                style={{ ...fillStyle(color), borderColor: 'var(--mila-ctx-border)' }}
                onPointerDown={event => { event.preventDefault(); event.stopPropagation(); }} onClick={() => change?.(color)}>
                <span aria-hidden="true" className="absolute left-0 right-0 top-0 h-[calc(5px*var(--mila-ui-scale))]" style={{ backgroundColor: color }} />
              </button>
            ))}
          </div>
        </>}
        <div className="my-3 h-px" style={{ backgroundColor: 'var(--mila-ctx-divider)' }} />
        <label className="flex h-8 cursor-pointer items-center gap-2 rounded px-1 text-xs hover:bg-black/5 focus-within:outline focus-within:outline-2">
          <span className="relative h-5 w-6 overflow-hidden rounded-[calc(2px*var(--mila-ui-scale))] border" style={{ ...fillStyle(value), borderColor: 'var(--mila-ctx-border)' }}>
            {!backgroundMode && <span aria-hidden="true" className="absolute left-0 right-0 top-0 h-[calc(5px*var(--mila-ui-scale))]" style={{ backgroundColor: safeAccent || '#ffffff' }} />}
            <input type="color" aria-label={`Choose custom ${backgroundMode ? 'background' : 'accent'} color`} value={getItemAccentColor(value) || '#ffffff'}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              onPointerDown={event => event.stopPropagation()} onChange={event => change?.(event.currentTarget.value)} />
          </span>
          <span>Custom color…</span>
        </label>
      </>
    );
  };

  return (
    <>
      {hasMixedColors && <span id="item-color-mixed-description" className="sr-only">Colors differ. The picker shows the first selected card.</span>}
      <button ref={anchorRef} type="button" data-note-toolbar aria-label="Item color" aria-describedby={hasMixedColors ? 'item-color-mixed-description' : undefined} title="Color"
        aria-haspopup="dialog" aria-expanded={open} aria-controls="item-color-picker" aria-pressed={Boolean(hasAnyColor || open)}
        className="flex h-[calc(44px*var(--mila-ui-scale))] w-[calc(54px*var(--mila-ui-scale))] flex-col items-center justify-center gap-[calc(1px*var(--mila-ui-scale))] rounded text-[calc(11px*var(--mila-ui-scale))] leading-3 hover:bg-black/5 focus-visible:outline focus-visible:outline-2"
        onPointerDown={event => event.preventDefault()} onKeyDown={stopColorMenuKeyPropagation}
        onClick={event => {
          anchorRef.current = event.currentTarget;
          const next = !openRef.current;
          openRef.current = next;
          setOpen(next);
          if (next && event.detail === 0) requestAnimationFrame(() => firstChoiceRef.current?.focus({ preventScroll: true }));
        }}>
        <span className={`relative flex h-[calc(32px*var(--mila-ui-scale))] w-[calc(32px*var(--mila-ui-scale))] items-center justify-center rounded-[calc(3px*var(--mila-ui-scale))] transition-colors ${selectedValue || open ? 'bg-black/10' : ''}`}>
          <Palette size={21} strokeWidth={1.8} />
          {safeAccent && <span aria-hidden="true" className="absolute bottom-[2px] left-1/2 h-[calc(3px*var(--mila-ui-scale))] w-[calc(16px*var(--mila-ui-scale))] -translate-x-1/2 rounded-full" style={{ backgroundColor: safeAccent }} />}
        </span>
        <span>Color</span>
      </button>

      {open && createPortal(
        <ContextMenuSurface ref={surfaceRef} id="item-color-picker" role="dialog" aria-label="Item color"
          data-note-toolbar className={`fixed z-[100] ${supportsBackground ? 'w-[calc(208px*var(--mila-ui-scale))]' : 'w-[calc(184px*var(--mila-ui-scale))]'} p-4 shadow-lg`} style={{ top: 8, left: 72 }}
          onPointerDown={event => event.stopPropagation()} onKeyDown={stopColorMenuKeyPropagation}>
          {supportsBackground && <div className="mb-3 grid grid-cols-2 rounded border p-0.5" style={{ borderColor: 'var(--mila-ctx-border)' }}>
            {['background', 'accent'].map(tab => <button key={tab} type="button" aria-pressed={mode === tab}
              className={`h-7 rounded text-xs ${mode === tab ? 'bg-black/10 font-medium' : ''}`}
              onPointerDown={event => { event.preventDefault(); event.stopPropagation(); }} onClick={() => setMode(tab)}>
              {tab === 'background' ? 'Background' : 'Top strip'}
            </button>)}
          </div>}
          {renderColorChoices(safeMode)}
        </ContextMenuSurface>,
        document.body
      )}
    </>
  );
}
