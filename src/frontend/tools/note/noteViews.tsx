import { ArrowLeft, Ellipsis } from 'lucide-react';
import NoteToolbarMore from '../../features/notes/NoteToolbarMore';
import { NoteToolbarPopupScope } from '../../features/notes/NoteToolbarPopupScope';
import { useDismissNoteToolbarPopup } from '../../features/notes/noteToolbarPopups';
import { ICON_SIZE } from '../../lib/uiScale';
import { ContextMenuDivider, ContextMenuRow } from '../../components/ContextMenuPrimitives';
import { FlatLayerActionRows, ItemMetadataFooter, LockActionRow } from '../../components/ContextMenuActionRows';
import type { ItemMenuProps, CardSidebarSlots } from '../cardConfiguration';

function NoteCardActions({ onClick }: { onClick: CardSidebarSlots['onMore'] }) {
  const dismissPopup = useDismissNoteToolbarPopup();
  return <button type="button" className="mila-editor-tool mila-editor-tool-labeled" aria-haspopup="menu" title="Card actions"
    onPointerDown={event => event.preventDefault()} onClick={event => {
      if (dismissPopup?.() !== false) onClick(event);
    }}><Ellipsis size={ICON_SIZE.md} aria-hidden="true" /><span>Card actions</span></button>;
}

export function NoteExtraActions({ slots, editing = false }: { slots: CardSidebarSlots; editing?: boolean }) {
  return <>
    {editing && <>{slots.color}{slots.noteActions?.labels}{slots.reaction}{slots.noteActions?.comment}</>}
    {slots.noteActions?.github}
    {!slots.presentation.containerId && <NoteCardActions onClick={slots.onMore} />}
    {!slots.presentation.containerId && !editing && <button type="button" className="mila-editor-tool mila-editor-tool-labeled"
      title="Back to tools" onClick={slots.onBack}><ArrowLeft size={ICON_SIZE.sm} aria-hidden="true" /><span>Back</span></button>}
  </>;
}

export function NoteSidebarMenu({ item, onConvert, onToggleLock, selectionHasUnsorted, onSendToFront, onSendToBack }: ItemMenuProps) {
  return <div className="w-full">
    {onConvert && <ContextMenuRow onClick={() => onConvert(item)}>Convert to Document</ContextMenuRow>}
    <ContextMenuDivider margin={4} />
    <LockActionRow locked={Boolean(item.data?.locked)} onToggleLock={onToggleLock} />
    <FlatLayerActionRows selectionHasUnsorted={selectionHasUnsorted} onSendToFront={onSendToFront} onSendToBack={onSendToBack} />
    <ItemMetadataFooter data={item.data} />
  </div>;
}

export function NoteSelectedSidebar(slots: CardSidebarSlots) {
  return <NoteToolbarPopupScope>
    <div className="mila-note-actions">
      {slots.color}{slots.noteActions?.labels}{slots.reaction}{slots.noteActions?.comment}
      {(slots.noteActions?.github || !slots.presentation.containerId) && <NoteToolbarMore><NoteExtraActions slots={slots} /></NoteToolbarMore>}
    </div>
  </NoteToolbarPopupScope>;
}

export function NoteEditingSidebar(slots: CardSidebarSlots) {
  return <NoteToolbarPopupScope>{slots.formatting}</NoteToolbarPopupScope>;
}
