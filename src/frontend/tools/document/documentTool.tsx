import { Captions, FileText, Image } from 'lucide-react';
import { getDefaultItemDimensions } from '../../../shared/domain/itemGeometry';
import { createNoteContent } from '../../../shared/domain/noteContent';
import { BoardTool } from '../BoardTool';
import DocumentCard from '../../features/documents/DocumentCard';
import { ICON_SIZE } from '../../lib/uiScale';
import SidebarActionControl from '../../components/SidebarActionControl';
import type { CardDefinition, CardMenuDefinition, CardSidebarDefinition, ToolContext, ToolItem, SidebarControlProps } from '../cardConfiguration';

export const documentToolbar = { type: 'document', label: 'Document', icon: FileText, iconClass: 'text-n-200', available: true, draggable: true } as const;
export const documentMenu: CardMenuDefinition = { syncedCopy: true, rename: true, conversionLabel: 'Convert to Note' };
export const documentSidebar: CardSidebarDefinition = {
  selected: slots => <>{slots.color}<DocumentDisplayModeControl presentation={slots.presentation} disabled={slots.disabled} /><DocumentCaptionControl presentation={slots.presentation} disabled={slots.disabled} />{slots.shared}</>,
  editing: slots => <>{slots.color}{slots.shared}<DocumentDisplayModeControl presentation={slots.presentation} disabled={slots.disabled} /><DocumentCaptionControl presentation={slots.presentation} disabled={slots.disabled} />{slots.formatting}</>
};

export function DocumentDisplayModeControl({ presentation, disabled }: SidebarControlProps) {
  return <SidebarActionControl label="Display mode" Icon={Image} active={presentation.detailView} title="Display mode" disabled={disabled} onToggle={presentation.toggleDisplayMode} dataDocumentModeToggle />;
}

export function DocumentCaptionControl({ presentation, disabled }: SidebarControlProps) {
  return presentation.detailView ? <SidebarActionControl label="Caption" Icon={Captions} active={presentation.captionVisible} disabled={disabled} onToggle={presentation.toggleCaption} /> : null;
}

export class DocumentTool extends BoardTool {
  constructor() {
    super('document', 'Document', <FileText size={ICON_SIZE.xl} />);
  }

  getInitialData() {
    return { title: 'New Document', content: createNoteContent(), ...getDefaultItemDimensions(this.type) };
  }

  onDoubleClick(item: ToolItem, ctx: ToolContext) {
    ctx.onOpenFilePreview?.(item);
  }

  render(item: ToolItem, ctx: ToolContext) {
    return <DocumentCard item={item} ctx={ctx} />;
  }
}

export const documentCard: CardDefinition = { type: 'document', sidebar: documentSidebar, createTool: () => new DocumentTool(), menu: documentMenu, moreToolbars: [documentToolbar] };
