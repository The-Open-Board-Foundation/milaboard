import SidebarMoreIcon from '../../components/SidebarMoreIcon';
import { NoteToolbarPopupScope } from '../../features/notes/NoteToolbarPopupScope';
import { useDismissNoteToolbarPopup } from '../../features/notes/noteToolbarPopups';
import TaskListTitleButton from '../../features/todos/TaskListTitleButton';
import type { CardSidebarSlots } from '../cardConfiguration';

function TodoSelectedControls({ slots }: { slots: CardSidebarSlots }) {
  const { presentation, disabled } = slots;
  const dismissPopup = useDismissNoteToolbarPopup();
  return <div className="mila-todo-rail">
    {slots.color}
    <TaskListTitleButton visible={presentation.titleVisible} onClick={presentation.toggleTitle} disabled={disabled} />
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
