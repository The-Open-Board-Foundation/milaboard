import type { MouseEventHandler } from 'react';
import { ArrowLeft, MoreHorizontal } from 'lucide-react';
import { ICON_SIZE } from '../../lib/uiScale';
import { ContextMenuDivider, ContextMenuRow } from '../../components/ContextMenuPrimitives';
import { FlatLayerActionRows, ItemMetadataFooter, LockActionRow } from '../../components/ContextMenuActionRows';
import type { ItemMenuProps, CardSidebarSlots } from '../cardConfiguration';

function NoteBackButton({ onClick }: { onClick: () => void }) {
  return <button type="button" aria-label="Back to tools" className="w-full py-2 text-ui-sm" onClick={onClick}><ArrowLeft size={ICON_SIZE.sm} className="mx-auto" /></button>;
}

function NoteMoreButton({ onClick, preserveFocus = false }: { onClick: MouseEventHandler<HTMLButtonElement>; preserveFocus?: boolean }) {
  return <button type="button" aria-label="More note actions" data-note-toolbar className="mila-toolbar-more-trigger-icon flex items-center justify-center rounded-ui-sm bg-n-600 text-white" onPointerDown={preserveFocus ? event => event.preventDefault() : undefined} onClick={onClick}><MoreHorizontal size={ICON_SIZE.md} /></button>;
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
  return <>{!slots.presentation.containerId && <NoteBackButton onClick={slots.onBack} />}{slots.color}{slots.shared}{!slots.presentation.containerId && <NoteMoreButton onClick={slots.onMore} />}</>;
}

export function NoteEditingSidebar(slots: CardSidebarSlots) {
  return <>{slots.shared}{slots.color}{!slots.presentation.containerId && <NoteMoreButton preserveFocus onClick={slots.onMore} />}{slots.formatting}</>;
}
