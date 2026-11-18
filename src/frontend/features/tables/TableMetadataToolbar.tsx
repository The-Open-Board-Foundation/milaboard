import { Captions, Type } from 'lucide-react';

function MetadataButton({ label, visible, onClick, Icon }: any) {
  return (
    <button type="button" data-note-toolbar aria-label={label} aria-pressed={visible} title={label} disabled={typeof onClick !== 'function'}
      className="flex h-[calc(44px*var(--mila-ui-scale))] w-[calc(54px*var(--mila-ui-scale))] flex-col items-center justify-center gap-[calc(1px*var(--mila-ui-scale))] rounded text-[calc(11px*var(--mila-ui-scale))] leading-3 hover:bg-black/5 focus-visible:outline focus-visible:outline-2 disabled:cursor-not-allowed disabled:opacity-40"
      onPointerDown={event => event.preventDefault()} onKeyDown={event => event.stopPropagation()} onClick={onClick}>
      <span className={`flex h-[calc(32px*var(--mila-ui-scale))] w-[calc(32px*var(--mila-ui-scale))] items-center justify-center rounded-[calc(3px*var(--mila-ui-scale))] transition-colors ${visible ? 'bg-black/10' : ''}`}>
        <Icon size={20} strokeWidth={1.8} />
      </span>
      <span>{label}</span>
    </button>
  );
}

export default function TableMetadataToolbar({ presentation }: any) {
  if (presentation?.type !== 'table') return null;
  return (
    <div className="flex w-full flex-col items-center gap-[calc(5px*var(--mila-ui-scale))]" data-note-toolbar aria-label="Table title and caption tools">
      <MetadataButton label="Title" visible={presentation.titleVisible} onClick={presentation.toggleTitle} Icon={Type} />
      <MetadataButton label="Caption" visible={presentation.captionVisible} onClick={presentation.toggleCaption} Icon={Captions} />
    </div>
  );
}
