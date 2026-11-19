import { useState, type MouseEventHandler, type PointerEvent, type PointerEventHandler } from 'react';
import type { ToolItem } from './cardConfiguration';
import { ArrowUpRight } from 'lucide-react';
import { ICON_SIZE } from '../lib/uiScale';

export const ResizeGrabber = ({ cursorClass, onPointerDown, onDoubleClick = undefined }: { cursorClass: string; onPointerDown: PointerEventHandler<HTMLDivElement>; onDoubleClick?: MouseEventHandler<HTMLDivElement> }) => (
  <div className={`mila-resize-grabber absolute bottom-0 right-0 ${cursorClass} flex items-end justify-end p-0 opacity-0 group-hover:opacity-100 z-sticky pointer-events-auto`} onPointerDown={onPointerDown} onDoubleClick={onDoubleClick}>
    <svg className="mila-resize-grabber-glyph" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
      <line x1="12" y1="0" x2="0" y2="12" />
      <line x1="12" y1="4" x2="4" y2="12" />
      <line x1="12" y1="8" x2="8" y2="12" />
    </svg>
  </div>
);

export const LinkButton = ({ onPointerDown, item }: { onPointerDown: (event: PointerEvent<HTMLDivElement>, item: ToolItem) => void; item: ToolItem }) => {
  const [isHovered, setIsHovered] = useState(false);
  return (
    <div className="absolute top-0 right-0 -translate-y-1/2 translate-x-1/2 w-6 h-6 flex items-center justify-center z-bar cursor-crosshair pointer-events-auto" onMouseEnter={() => setIsHovered(true)} onMouseLeave={() => setIsHovered(false)} onPointerDown={(event) => { event.stopPropagation(); onPointerDown(event, item); }}>
      <div className={`rounded-full bg-white flex items-center justify-center shadow-md transition-all duration-normal ease-out select-none ${isHovered ? 'w-5 h-5 text-heading' : 'w-2 h-2'}`}>
        {isHovered && <ArrowUpRight size={ICON_SIZE.sm} strokeWidth={2.5} />}
      </div>
    </div>
  );
};
