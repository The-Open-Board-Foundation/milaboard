import SidebarMoreIcon from '../../frontend/components/SidebarMoreIcon';
import { NoteToolbarPopupScope } from '../../frontend/features/notes/NoteToolbarPopupScope';
import { useDismissNoteToolbarPopup } from '../../frontend/features/notes/noteToolbarPopups';
import type { CardSidebarSlots } from '../../frontend/tools/cardConfiguration';

function LinkSidebarMore({ disabled, onMore }: Pick<CardSidebarSlots, 'disabled' | 'onMore'>) {
  const dismissPopup = useDismissNoteToolbarPopup();
  return <button type="button" className="mila-sidebar-more-button" data-note-toolbar
    aria-label="More link actions" title="More link actions" aria-haspopup="menu" disabled={disabled}
    onClick={event => { if (dismissPopup?.() !== false) onMore(event, true); }}>
    <SidebarMoreIcon />
  </button>;
}

export function LinkSelectedSidebar({ color, noteActions, reaction, extra, disabled, onMore }: CardSidebarSlots) {
  return <NoteToolbarPopupScope>
    <div className="mila-link-selected-rail" role="group" aria-label="Link tools">
      {color && <div className="mila-link-selected-color">{color}</div>}
      {noteActions?.labels}
      {reaction}
      {noteActions?.comment}
      {extra}
      <LinkSidebarMore disabled={disabled} onMore={onMore} />
    </div>
  </NoteToolbarPopupScope>;
}
