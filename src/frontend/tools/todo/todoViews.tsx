import { CalendarDays, Users } from 'lucide-react';
import { ICON_SIZE } from '../../lib/uiScale';
import TaskListTitleButton from '../../features/todos/TaskListTitleButton';
import type { SidebarControlProps, CardSidebarSlots } from '../cardConfiguration';

function TodoSidebarControls({ presentation, disabled, pending, canWrite }: SidebarControlProps) {
  return <>
    <TaskListTitleButton visible={presentation.titleVisible} onClick={presentation.toggleTitle} />
    {presentation.selectedTaskId && presentation.toggleTaskDueDate && <button type="button" data-note-toolbar aria-label="Due date" title="Due date" aria-pressed={presentation.selectedTaskShowDueDate} disabled={disabled || pending || !canWrite} className="flex h-10 w-13.5 flex-col items-center justify-center gap-0.5 rounded text-ui-2xs hover:bg-white/10 focus-visible:outline focus-visible:outline-2 disabled:opacity-50" onPointerDown={event => event.preventDefault()} onClick={() => presentation.toggleTaskDueDate?.(!presentation.selectedTaskShowDueDate)}><CalendarDays size={ICON_SIZE.md} strokeWidth={1.8} /><span>Due date</span></button>}
    {presentation.selectedTaskId && <button type="button" data-note-toolbar aria-label="Assign" title="Assign" aria-pressed={presentation.selectedTaskShowAssignments} disabled={disabled || pending || !canWrite || typeof presentation.toggleAssignments !== 'function'} className="mila-link-toolbar-control flex w-full shrink-0 flex-col items-center text-center focus-visible:outline focus-visible:outline-2 disabled:opacity-50" onPointerDown={event => event.preventDefault()} onClick={() => presentation.toggleAssignments?.(!presentation.selectedTaskShowAssignments)}><span className="mila-link-toolbar-control-icon mila-toolbar-icon flex items-center justify-center"><Users size={ICON_SIZE.lg} aria-hidden="true" /></span><span className="mila-link-toolbar-control-label mila-toolbar-label select-none">Assign</span></button>}
  </>;
}

export function TodoSelectedSidebar(slots: CardSidebarSlots) {
  return <>{slots.color}{slots.shared}<TodoSidebarControls presentation={slots.presentation} disabled={slots.disabled} pending={slots.pending} canWrite={slots.canWrite} /></>;
}
