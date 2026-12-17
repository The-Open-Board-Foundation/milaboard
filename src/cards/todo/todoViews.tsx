import { CalendarDays, UserPlus } from 'lucide-react';
import SidebarActionControl from '../../frontend/components/SidebarActionControl';
import SidebarMoreIcon from '../../frontend/components/SidebarMoreIcon';
import { NoteToolbarPopupScope } from '../../frontend/features/notes/NoteToolbarPopupScope';
import { useDismissNoteToolbarPopup } from '../../frontend/features/notes/noteToolbarPopups';
import TaskListTitleButton from '../../frontend/features/todos/TaskListTitleButton';
import type { CardSidebarSlots } from '../../frontend/tools/cardConfiguration';

function TodoSelectedControls({ slots }: { slots: CardSidebarSlots }) {
  const { presentation, disabled } = slots;
  const dismissPopup = useDismissNoteToolbarPopup();
  return <div className="mila-todo-rail">
    {slots.color}
    <TaskListTitleButton visible={presentation.titleVisible} onClick={presentation.toggleTitle} disabled={disabled} />
    {presentation.selectedTaskId && <>
      {slots.reaction}
      <SidebarActionControl label="Due date" Icon={CalendarDays} active={presentation.selectedTaskShowDueDate}
        disabled={disabled || !slots.canWrite || slots.pending || !presentation.toggleTaskDueDate}
        onToggle={() => presentation.toggleTaskDueDate?.(!presentation.selectedTaskShowDueDate)} />
      <SidebarActionControl label="Assign" Icon={UserPlus}
        disabled={disabled || !slots.canWrite || slots.pending || !presentation.openAssignments}
        onToggle={() => presentation.openAssignments?.()} />
      {slots.noteActions?.labels}
    </>}
    {slots.noteActions?.comment}
    <button type="button" data-note-toolbar className="mila-sidebar-more-button" aria-label="More To-do actions"
      title="More To-do actions" aria-haspopup="menu" disabled={disabled}
      onClick={event => { if (dismissPopup?.() !== false) slots.onMore(event, true); }}>
      <SidebarMoreIcon />
    </button>
  </div>;
}

export function TodoSelectedSidebar(slots: CardSidebarSlots) {
  return <NoteToolbarPopupScope><TodoSelectedControls slots={slots} /></NoteToolbarPopupScope>;
}

export function TodoEditingSidebar(slots: CardSidebarSlots) {
  return <NoteToolbarPopupScope>{slots.formatting}</NoteToolbarPopupScope>;
}
