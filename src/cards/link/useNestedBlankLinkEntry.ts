import type { KeyboardEvent, MouseEvent, RefObject } from 'react';
import { useSelectedNoteClick } from '../../frontend/features/notes/useSelectedNoteClick';

/** A blank field can start editing only after a press on an already selected card. */
export function useNestedBlankLinkEntry(
  ref: RefObject<HTMLDivElement | null>, available: boolean, selected: boolean, scope: string, onEdit: () => void
) {
  const canEdit = available && selected;
  const clickIntent = useSelectedNoteClick(canEdit, scope, onEdit, ref);

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!canEdit || event.target !== event.currentTarget || event.defaultPrevented || event.key !== 'Enter'
        || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229
        || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    event.stopPropagation();
    onEdit();
  };

  return {
    tabIndex: canEdit ? 0 : undefined,
    onKeyDown,
    onDoubleClick: (event: MouseEvent<HTMLDivElement>) => {
      if (clickIntent.isTouchDoubleClick(event)) event.stopPropagation();
    },
    onClick: (event: MouseEvent<HTMLDivElement>) => {
      clickIntent.onClick(event);
      if (canEdit && !event.defaultPrevented && event.button === 0
          && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
        event.currentTarget.focus({ preventScroll: true });
      }
    }
  };
}
