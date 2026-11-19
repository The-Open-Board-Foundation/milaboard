import type { MouseEventHandler } from 'react';
import { ArrowLeft, Heading1, MoreHorizontal, Type } from 'lucide-react';
import { getDefaultItemDimensions, NOTE_DEFAULT_WIDTH_GU } from '../../../shared/domain/itemGeometry';
import { createNoteContent } from '../../../shared/domain/noteContent';
import { BoardTool } from '../BoardTool';
import NoteCard from '../../features/notes/NoteCard';
import { ICON_SIZE } from '../../lib/uiScale';
import { NoteToolbarIcon } from '../toolbarIcons';
import { ContextMenuDivider, ContextMenuRow } from '../../components/ContextMenuPrimitives';
import { FlatLayerActionRows, ItemMetadataFooter, LockActionRow } from '../../components/ContextMenuActionRows';
import type { CardDefinition, CardMenuDefinition, CardSidebarDefinition, ToolContext, ToolItem, ItemMenuProps } from '../cardConfiguration';

export const noteToolbar = { type: 'note', label: 'Note', icon: NoteToolbarIcon, draggable: true, editOnCreate: true } as const;
export const noteMenu: CardMenuDefinition = { syncedCopy: true, conversionLabel: 'Convert to Document' };
export const headingToolbar = { type: 'heading', label: 'Heading', icon: Heading1, iconClass: 'text-white', tileClass: 'bg-transparent border border-dashed border-n-500', available: true, draggable: true } as const;
export const noteSidebar: CardSidebarDefinition = {
  selected: slots => <>{!slots.presentation.containerId && <NoteBackButton onClick={slots.onBack} />}{slots.color}{slots.shared}{!slots.presentation.containerId && <NoteMoreButton onClick={slots.onMore} />}</>,
  editing: slots => <>{slots.shared}{slots.color}{!slots.presentation.containerId && <NoteMoreButton preserveFocus onClick={slots.onMore} />}{slots.formatting}</>
};

export function NoteBackButton({ onClick }: { onClick: () => void }) {
  return <button type="button" aria-label="Back to tools" className="w-full py-2 text-ui-sm" onClick={onClick}><ArrowLeft size={ICON_SIZE.sm} className="mx-auto" /></button>;
}

export function NoteMoreButton({ onClick, preserveFocus = false }: { onClick: MouseEventHandler<HTMLButtonElement>; preserveFocus?: boolean }) {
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

// Concrete Implementation: A Sticky Note
export class NoteTool extends BoardTool {
  constructor() {
    super('note', 'Note', <Type size={ICON_SIZE.xl} />);
  }

  getInitialData() {
    return {
      content: createNoteContent(),
      ...getDefaultItemDimensions(this.type),
      width: 338,
      widthGU: NOTE_DEFAULT_WIDTH_GU,
      autoHeight: true
    };
  }

  onDoubleClick(item: ToolItem, ctx: ToolContext) {
    ctx.setEditing?.(true);
  }

  render(item: ToolItem, ctx: ToolContext) {
    return <NoteCard item={item} ctx={ctx} />;
  }
}

export const noteCard: CardDefinition = { type: 'note', sidebar: noteSidebar, createTool: () => new NoteTool(), menu: noteMenu, toolbar: noteToolbar, moreToolbars: [headingToolbar] };
