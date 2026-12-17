import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight, Captions, Minus, SlidersHorizontal } from 'lucide-react';
import ItemColorControl from '../../frontend/features/items/ItemColorControl';
import { LINE_WEIGHTS, getLineStyle } from '../../shared/domain/lineStyle';
import { useAnchoredPopupPosition } from '../../frontend/hooks/useAnchoredPopupPosition';
import { ICON_SIZE } from '../../frontend/lib/uiScale';

function Control({ label, icon: Icon, active, onClick, disabled }: any) {
  return <button type="button" data-note-toolbar aria-label={label} aria-pressed={active} disabled={disabled}
    className="mila-link-toolbar-control flex w-full shrink-0 flex-col items-center text-center focus-visible:outline focus-visible:outline-2 disabled:opacity-50"
    onClick={onClick}>
    <span className={`mila-link-toolbar-control-icon mila-toolbar-icon flex items-center justify-center ${active ? 'outline outline-2 outline-white' : ''}`}><Icon size={ICON_SIZE.lg} aria-hidden="true" /></span>
    <span className="mila-link-toolbar-control-label mila-toolbar-label select-none">{label}</span>
  </button>;
}

export default function LineToolbar({ data, onChange, onLabel, canLabel, disabled }: any) {
  const line = getLineStyle(data);
  const [open, setOpen] = useState(false);
  const trigger = useRef<any>(null), popup = useRef<any>(null);
  useAnchoredPopupPosition(open, trigger, popup);
  useEffect(() => {
    if (!open) return undefined;
    const outside = (event: any) => { if (!trigger.current?.contains(event.target) && !popup.current?.contains(event.target)) setOpen(false); };
    const key = (event: any) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setOpen(false); trigger.current?.focus(); } };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', key, true);
    return () => { document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', key, true); };
  }, [open]);
  return <div className="flex w-full flex-col items-center gap-1.25">
    <ItemColorControl type="arrow" supportsBackground={false} backgroundColor={undefined} onBackgroundChange={undefined} accentColor={line.color} onAccentChange={(color: any) => onChange({ color })} />
    <Control label="Start" icon={ArrowLeft} active={line.startArrow} disabled={disabled} onClick={() => onChange({ startArrow: !line.startArrow })} />
    <Control label="End" icon={ArrowRight} active={line.endArrow} disabled={disabled} onClick={() => onChange({ endArrow: !line.endArrow })} />
    {canLabel && <Control label="Label" icon={Captions} active={line.labelVisible} disabled={disabled} onClick={onLabel} />}
    <Control label="Dashed" icon={Minus} active={line.dashed} disabled={disabled} onClick={() => onChange({ lineStyle: line.dashed ? 'solid' : 'dashed' })} />
    <div ref={trigger} className="w-full"><Control label="Weight" icon={SlidersHorizontal} active={open} disabled={disabled} onClick={() => setOpen(value => !value)} /></div>
    {open && createPortal(<div ref={popup} role="menu" aria-label="Line weight" className="fixed z-sidebar-popup-top flex gap-1 rounded border p-2 shadow-lg"
      style={{ background: 'var(--mila-menu-bg)', color: 'var(--mila-menu-text)', borderColor: 'var(--mila-menu-border)' }}>
      {LINE_WEIGHTS.map(weight => <button type="button" role="menuitemradio" aria-checked={line.weight === weight} aria-label={`${weight} px`} key={weight}
        className={`flex h-8 w-8 items-center justify-center rounded hover:bg-white/10 ${line.weight === weight ? 'outline outline-2' : ''}`}
        onClick={() => { onChange({ lineWeight: weight }); setOpen(false); }}><span aria-hidden="true" style={{ width: 18, height: weight, background: 'currentColor', transform: 'rotate(-45deg)' }} /></button>)}
    </div>, document.body)}
  </div>;
}
