import type { KeyboardEvent as ReactKeyboardEvent } from 'react';

/** Handle keyboard actions shared by the inline date input and its calendar. */
interface DateKeyTarget {
  rowId?: string;
  columnId?: string;
  anchor?: HTMLElement | null;
}

interface DateKeyOptions {
  inside: boolean;
  target?: DateKeyTarget | null;
  onFinish: () => unknown;
  onCancel: () => void;
  onNavigate?: (direction: number, target: DateKeyTarget | null | undefined) => void;
  onFocusAfterFinish?: (target: DateKeyTarget | null | undefined) => void;
}

/** A React key event or a native one. */
type DateKeyEvent = KeyboardEvent | ReactKeyboardEvent;

export const handleTableDateEditorKey = (event: DateKeyEvent, {
  inside,
  target,
  onFinish,
  onCancel,
  onNavigate,
  onFocusAfterFinish
}: DateKeyOptions) => {
  if (inside) event.stopPropagation();
  const nativeEvent = 'nativeEvent' in event ? event.nativeEvent : event;
  if (!inside || event.defaultPrevented || nativeEvent.isComposing || nativeEvent.keyCode === 229) return false;

  if (event.key === 'Escape') {
    event.preventDefault();
    onCancel();
    return true;
  }
  if (event.key === 'Tab') {
    event.preventDefault();
    const direction = event.shiftKey ? -1 : 1;
    void Promise.resolve(onFinish()).then(saved => {
      if (saved) onNavigate?.(direction, target);
    });
    return true;
  }
  if (event.key === 'Enter') {
    if (event.target instanceof HTMLSelectElement) return false;
    event.preventDefault();
    void Promise.resolve(onFinish()).then(saved => {
      if (saved) onFocusAfterFinish?.(target);
    });
    return true;
  }
  return false;
};
