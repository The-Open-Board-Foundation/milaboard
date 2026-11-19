import { Type } from 'lucide-react';

export default function TaskListTitleButton({ visible = false, onClick }: any) {
  return (
    <button type="button" data-note-toolbar aria-label="Title" aria-pressed={visible} title="Title"
      className="flex h-11 w-13.5 flex-col items-center justify-center gap-0.25 rounded text-ui-xs leading-3 hover:bg-black/5 focus-visible:outline focus-visible:outline-2"
      onPointerDown={event => event.preventDefault()} onKeyDown={event => event.stopPropagation()} onClick={onClick}>
      <span className={`flex h-8 w-8 items-center justify-center rounded-ui-sm transition-colors ${visible ? 'bg-black/10' : ''}`}>
        <Type size={21} strokeWidth={1.8} />
      </span>
      <span>Title</span>
    </button>
  );
}
