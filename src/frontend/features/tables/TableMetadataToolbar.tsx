import { Captions, Type, type LucideIcon } from 'lucide-react';
import { ICON_SIZE } from '../../lib/uiScale';
import type { SidebarPresentation } from '../../tools/cardConfiguration';

interface MetadataButtonProps {
  label: string;
  visible?: boolean;
  onClick?: () => unknown;
  Icon: LucideIcon;
}

function MetadataButton({ label, visible, onClick, Icon }: MetadataButtonProps) {
  return (
    <button type="button" data-note-toolbar aria-label={label} aria-pressed={visible} title={label} disabled={typeof onClick !== 'function'}
      className="flex h-11 w-13.5 flex-col items-center justify-center gap-0.25 rounded text-ui-xs leading-3 hover:bg-black/5 focus-visible:outline focus-visible:outline-2 disabled:cursor-not-allowed disabled:opacity-40"
      onPointerDown={event => event.preventDefault()} onKeyDown={event => event.stopPropagation()} onClick={onClick}>
      <span className={`flex h-8 w-8 items-center justify-center rounded-ui-sm transition-colors ${visible ? 'bg-black/10' : ''}`}>
        <Icon size={ICON_SIZE.xl} strokeWidth={1.8} />
      </span>
      <span>{label}</span>
    </button>
  );
}

export default function TableMetadataToolbar({ presentation }: { presentation: SidebarPresentation }) {
  if (presentation?.type !== 'table') return null;
  return (
    <div className="flex w-full flex-col items-center gap-1.25" data-note-toolbar aria-label="Table title and caption tools">
      <MetadataButton label="Title" visible={presentation.titleVisible} onClick={presentation.toggleTitle} Icon={Type} />
      <MetadataButton label="Caption" visible={presentation.captionVisible} onClick={presentation.toggleCaption} Icon={Captions} />
    </div>
  );
}
