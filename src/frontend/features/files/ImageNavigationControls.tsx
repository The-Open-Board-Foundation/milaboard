import { ChevronLeft, ChevronRight } from 'lucide-react';

export default function ImageNavigationControls({ canNavigate = false, onNavigate }: any) {
  return <div className="flex items-center gap-1">
    <button type="button" aria-label="Previous image" disabled={!canNavigate} onClick={() => onNavigate?.(-1)} className="rounded p-1 hover:bg-black/5 disabled:opacity-40"><ChevronLeft size={18} /></button>
    <button type="button" aria-label="Next image" disabled={!canNavigate} onClick={() => onNavigate?.(1)} className="rounded p-1 hover:bg-black/5 disabled:opacity-40"><ChevronRight size={18} /></button>
  </div>;
}
