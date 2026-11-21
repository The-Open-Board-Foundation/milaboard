import { ArrowLeft, ArrowRight } from 'lucide-react';
import { ICON_SIZE } from '../../lib/uiScale';

export default function ImageNavigationControls({ canNavigate = false, onNavigate }: any) {
  return <div className="flex items-center gap-2">
    <button type="button" aria-label="Previous image" disabled={!canNavigate} onClick={() => onNavigate?.(-1)} className="cursor-pointer rounded p-1 text-white/75 transition-colors duration-fast hover:text-white disabled:cursor-default disabled:opacity-30"><ArrowLeft size={ICON_SIZE.md} /></button>
    <button type="button" aria-label="Next image" disabled={!canNavigate} onClick={() => onNavigate?.(1)} className="cursor-pointer rounded p-1 text-white/75 transition-colors duration-fast hover:text-white disabled:cursor-default disabled:opacity-30"><ArrowRight size={ICON_SIZE.md} /></button>
  </div>;
}
