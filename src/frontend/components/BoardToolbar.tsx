import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, MoreHorizontal, Palette, Pencil } from 'lucide-react';
import { boardIconOptions, getBoardIcon } from '../lib/boardOptions';
import { BOARD_PICKER_COLORS, DEFAULT_BOARD_COLOR } from '../../shared/domain/containerContent';
import { generateDualColorList } from '../../shared/domain/boardAutoColor';
import { getDefaultBoardColorPalette, isValidBoardColorPalette } from '../../shared/domain/boardDefaultColorPalette';
import { FALLBACK_PICKER_HEX } from '../lib/colors';
import { ICON_SIZE } from '../lib/uiScale';
import { useAnchoredPopupPosition } from '../hooks/useAnchoredPopupPosition';
import ContextMenuSurface from './ContextMenuSurface';

export default function BoardToolbar({ board, suggestedColors, onChange, onRename, onMore, onBack }: any) {
  const [picker, setPicker] = useState<'color' | 'icon' | null>(null);
  const anchorRef = useRef<any>(null);
  const popupRef = useRef<any>(null);
  const palette = useMemo(() => isValidBoardColorPalette(suggestedColors) ? suggestedColors : getDefaultBoardColorPalette(null), [suggestedColors]);
  const pairs = useMemo(() => generateDualColorList(palette).slice(0, 7), [palette]);
  useAnchoredPopupPosition(Boolean(picker), anchorRef, popupRef);
  useEffect(() => {
    if (!picker) return;
    const close = (event: PointerEvent) => {
      if (!popupRef.current?.contains(event.target) && !anchorRef.current?.contains(event.target)) setPicker(null);
    };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') setPicker(null); };
    document.addEventListener('pointerdown', close, true);
    document.addEventListener('keydown', key, true);
    return () => { document.removeEventListener('pointerdown', close, true); document.removeEventListener('keydown', key, true); };
  }, [picker]);
  const Icon = getBoardIcon(board.data.icon);
  const buttonClass = 'mila-link-toolbar-control flex w-full flex-col items-center text-center focus-visible:outline focus-visible:outline-2';
  const tileClass = 'mila-link-toolbar-control-icon mila-toolbar-icon flex items-center justify-center';
  const toggle = (kind: 'color' | 'icon', event: any) => { anchorRef.current = event.currentTarget; setPicker(picker === kind ? null : kind); };
  const setColor = (color: string, secondaryColor: string | null = null) => onChange({ color, secondaryColor, autoColorIndex: null });
  const swatch = (color: string, secondary: string | null = null) => <button key={`${color}-${secondary || ''}`} type="button" aria-label={secondary ? `Set board colors ${color} and ${secondary}` : `Set board color ${color}`} aria-pressed={board.data.color?.toLowerCase() === color.toLowerCase() && (board.data.secondaryColor || null)?.toLowerCase() === secondary?.toLowerCase()} className="h-5 w-6 rounded-ui-xs focus-visible:outline focus-visible:outline-2 aria-pressed:ring-2 aria-pressed:ring-offset-2" style={{ background: secondary ? `linear-gradient(45deg, ${color} 50%, ${secondary} 50%)` : color }} onClick={() => { setColor(color, secondary); setPicker(null); }} />;
  return <div className="flex w-full flex-col items-center gap-1.25">
    <button type="button" aria-label="Back to tools" className="w-full py-2 text-ui-sm" onClick={onBack}><ArrowLeft size={ICON_SIZE.sm} className="mx-auto" /></button>
    <button type="button" className={buttonClass} aria-label="Board color" aria-expanded={picker === 'color'} onClick={event => toggle('color', event)}>
      <span className={tileClass}><span className="h-5 w-5 rounded-ui-xs" style={{ backgroundColor: board.data.color || DEFAULT_BOARD_COLOR }} /></span><span className="mila-toolbar-label">Color</span>
    </button>
    <button type="button" className={buttonClass} aria-label="Board icon" aria-expanded={picker === 'icon'} onClick={event => toggle('icon', event)}>
      <span className={tileClass}>{board.data.label?.trim() && <Icon size={ICON_SIZE.md} fill="currentColor" style={{ color: /^#[\da-f]{6}$/i.test(board.data.secondaryColor || '') ? board.data.secondaryColor : undefined }} />}</span><span className="mila-toolbar-label">Icon</span>
    </button>
    <button type="button" className={buttonClass} onClick={onRename}>
      <span className={tileClass}><Pencil size={ICON_SIZE.md} /></span><span className="mila-toolbar-label">Rename</span>
    </button>
    <button type="button" aria-label="More board actions" className="mila-toolbar-more-trigger-icon flex items-center justify-center rounded-ui-sm bg-n-600 text-white" onClick={onMore}><MoreHorizontal size={ICON_SIZE.md} /></button>
    {picker && createPortal(<ContextMenuSurface ref={popupRef} role="dialog" aria-label={picker === 'color' ? 'Board colors' : 'Board icons'} className="fixed z-sidebar-popup-top w-50 p-4" style={{ top: 8, left: 72 }}>
      {picker === 'color' ? <>
        <div className="grid grid-cols-5 gap-2" aria-label="Basic colors">{BOARD_PICKER_COLORS.map(color => swatch(color))}</div>
        <div className="my-4 h-px bg-edge" />
        <div className="grid grid-cols-5 gap-2" aria-label="Two-color combinations">{pairs.map((pair: any) => swatch(pair.primary, pair.secondary))}</div>
        <div className="my-4 h-px bg-edge" />
        <div className="grid grid-cols-5 gap-2" aria-label="Suggested colors">{palette.map((color: string) => swatch(color))}</div>
        <label className="relative mt-4 flex h-8 cursor-pointer items-center justify-center gap-2 rounded-ui-sm border border-edge text-ui-xs hover:bg-black/10 focus-within:outline focus-within:outline-2"><Palette size={ICON_SIZE.md} />Custom color…<input type="color" aria-label="Custom board color" value={/^#[\da-f]{6}$/i.test(board.data.color || '') ? board.data.color : FALLBACK_PICKER_HEX} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" onChange={event => setColor(event.currentTarget.value)} /></label>
      </> : <div className="grid grid-cols-4 gap-2">{boardIconOptions.map(option => { const ChoiceIcon = option.icon; return <button key={option.value} type="button" aria-label={`Set board icon ${option.label}`} aria-pressed={board.data.icon === option.value} className="flex h-8 w-8 items-center justify-center rounded hover:bg-black/10 focus-visible:outline focus-visible:outline-2" onClick={() => { onChange({ icon: option.value }); setPicker(null); }}><ChoiceIcon size={ICON_SIZE.md} /></button>; })}</div>}
    </ContextMenuSurface>, document.body)}
  </div>;
}
