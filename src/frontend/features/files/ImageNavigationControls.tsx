import { ChevronLeft, ChevronRight } from 'lucide-react';
import { ICON_SIZE } from '../../lib/uiScale';

export default function ImageNavigationControls({ canNavigate = false, onNavigate }: any) {
  return <div className="flex items-center gap-1">
    <button type="button" aria-label="Previous image" disabled={!canNavigate} onClick={() => onNavigate?.(-1)} className="rounded p-1 hover:bg-black/5 disabled:opacity-40"><ChevronLeft size={ICON_SIZE.lg} /></button>
    <button type="button" aria-label="Next image" disabled={!canNavigate} onClick={() => onNavigate?.(1)} className="rounded p-1 hover:bg-black/5 disabled:opacity-40"><ChevronRight size={ICON_SIZE.lg} /></button>
  </div>;
}
