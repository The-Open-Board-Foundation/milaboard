import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { onDemandComponent } from '../../frontend/lib/onDemandComponent';
import ContextMenuSurface from '../../frontend/components/ContextMenuSurface';
import { usePopupPosition } from '../../frontend/hooks/usePopupPosition';
import type { TaskDueDatePickerProps } from './TaskDueDatePicker';
import { useTaskPopupDismiss } from './useTaskPopupDismiss';

const loadPicker = () => import('./TaskDueDatePicker');
const Picker = onDemandComponent(loadPicker, {
  loading: <p role="status" className="text-sm">Loading calendar…</p>,
  onError: (retry, props: TaskDueDatePickerProps) => <>
    <p role="alert" className="text-sm">The calendar could not be loaded.</p>
    <div className="mt-2 flex gap-3 text-sm">
      <button type="button" onClick={retry}>Retry</button>
      <button type="button" onClick={() => props.onClose(true)}>Close</button>
    </div>
  </>
});

export default function TaskDueDatePopover({
  anchor, opener, ...props
}: Omit<TaskDueDatePickerProps, 'onMeasured' | 'initialFocusRef'> & { anchor: HTMLElement; opener?: HTMLElement | null }) {
  const panelRef = useRef<HTMLDivElement>(null);
  const initialFocusRef = useRef<HTMLButtonElement>(null);
  const [calendarReady, setCalendarReady] = useState(false);
  const onMeasured = useCallback(() => setCalendarReady(true), []);
  usePopupPosition({ popupRef: panelRef, anchorElement: anchor, placement: 'top-center', gap: 6,
    positionKey: calendarReady ? 'calendar' : 'loading' });
  useTaskPopupDismiss(panelRef, true, opener, props.onClose);

  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (panel && !panel.contains(document.activeElement)) (initialFocusRef.current ?? panel).focus({ preventScroll: true });
  }, [anchor]);

  return createPortal(
    <ContextMenuSurface ref={panelRef} role="dialog" aria-label="Task due date" data-note-toolbar
      className="fixed z-popover-high w-[292px] min-w-0 overflow-y-auto p-5 shadow-lg"
      onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}
      onKeyDown={event => {
        event.stopPropagation();
        if (event.key !== 'Tab' || event.defaultPrevented) return;
        const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), select:not(:disabled), input:not(:disabled)'))
          .filter(control => control.tabIndex >= 0 && control.getClientRects().length > 0);
        const first = controls[0];
        const last = controls.at(-1);
        if (!first || (event.shiftKey ? document.activeElement === first : document.activeElement === last)) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        }
      }}>
      <Picker {...props} initialFocusRef={initialFocusRef} onMeasured={onMeasured} />
    </ContextMenuSurface>, document.body
  );
}
