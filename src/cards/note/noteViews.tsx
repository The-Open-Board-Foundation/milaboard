import { Ellipsis } from 'lucide-react';
import type { ReactNode } from 'react';
import { NoteToolbarPopupScope } from '../../frontend/features/notes/NoteToolbarPopupScope';
import { useDismissNoteToolbarPopup } from '../../frontend/features/notes/noteToolbarPopups';
import { ICON_SIZE } from '../../frontend/lib/uiScale';
import { ContextMenuDivider, ContextMenuRow } from '../../frontend/components/ContextMenuPrimitives';
import { FlatLayerActionRows, ItemMetadataFooter, LockActionRow } from '../../frontend/components/ContextMenuActionRows';
import SidebarMoreIcon from '../../frontend/components/SidebarMoreIcon';
import type { ItemMenuProps, CardSidebarSlots } from '../../frontend/tools/cardConfiguration';

function NoteCardActions({ onClick, selected = false, disabled }: { onClick: CardSidebarSlots['onMore']; selected?: boolean; disabled?: boolean }) {
  const dismissPopup = useDismissNoteToolbarPopup();
  const label = selected ? 'More note actions' : 'Card actions';
  return <button type="button" data-note-toolbar className={selected ? 'mila-sidebar-more-button' : 'mila-editor-tool mila-editor-tool-labeled'} aria-haspopup="menu"
    aria-label={label} title={label} disabled={disabled}
    onPointerDown={selected ? undefined : event => event.preventDefault()} onClick={event => {
      if (dismissPopup?.() !== false) onClick(event, selected);
    }}>{selected ? <SidebarMoreIcon /> : <><Ellipsis size={ICON_SIZE.md} aria-hidden="true" /><span>Card actions</span></>}</button>;
}

export function NoteExtraActions({ slots }: { slots: CardSidebarSlots }) {
  return <>
    {slots.color}{slots.noteActions?.labels}{slots.reaction}
    {slots.noteActions?.github}
    {!slots.presentation.containerId && <NoteCardActions onClick={slots.onMore} />}
  </>;
}

export function NoteSidebarMenu({ item, onConvert, onToggleLock, selectionHasUnsorted, onSendToFront, onSendToBack, github }: ItemMenuProps & { github?: ReactNode }) {
  return <div className="w-full">
    {onConvert && <ContextMenuRow onClick={() => onConvert(item)}>Convert to Document</ContextMenuRow>}
    <ContextMenuDivider margin={4} />
    <LockActionRow locked={Boolean(item.data?.locked)} onToggleLock={onToggleLock} />
    <FlatLayerActionRows selectionHasUnsorted={selectionHasUnsorted} onSendToFront={onSendToFront} onSendToBack={onSendToBack} />
    {github && <><ContextMenuDivider margin={4} />{github}</>}
    <ItemMetadataFooter data={item.data} />
  </div>;
}

export function NoteSelectedSidebar(slots: CardSidebarSlots) {
  return <NoteToolbarPopupScope>
    <div className="mila-note-actions">
      {slots.color}{slots.noteActions?.labels}{slots.reaction}{slots.noteActions?.comment}
      <NoteCardActions selected disabled={slots.disabled} onClick={slots.onMore} />
    </div>
  </NoteToolbarPopupScope>;
}

export function NoteEditingSidebar(slots: CardSidebarSlots) {
  return <NoteToolbarPopupScope>{slots.formatting}</NoteToolbarPopupScope>;
}
