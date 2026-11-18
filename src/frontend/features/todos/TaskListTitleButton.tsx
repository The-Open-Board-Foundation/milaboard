import { Type } from 'lucide-react';

export default function TaskListTitleButton({ visible = false, onClick }: any) {
  return (
    <button type="button" data-note-toolbar aria-label="Title" aria-pressed={visible} title="Title"
      className="flex h-[calc(44px*var(--mila-ui-scale))] w-[calc(54px*var(--mila-ui-scale))] flex-col items-center justify-center gap-[calc(1px*var(--mila-ui-scale))] rounded text-[calc(11px*var(--mila-ui-scale))] leading-3 hover:bg-black/5 focus-visible:outline focus-visible:outline-2"
      onPointerDown={event => event.preventDefault()} onKeyDown={event => event.stopPropagation()} onClick={onClick}>
      <span className={`flex h-[calc(32px*var(--mila-ui-scale))] w-[calc(32px*var(--mila-ui-scale))] items-center justify-center rounded-[calc(3px*var(--mila-ui-scale))] transition-colors ${visible ? 'bg-black/10' : ''}`}>
        <Type size={21} strokeWidth={1.8} />
      </span>
      <span>Title</span>
    </button>
  );
}
