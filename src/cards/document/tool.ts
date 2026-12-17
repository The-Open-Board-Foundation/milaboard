import { isDocumentDetailView } from '../../shared/domain/documentContent';
import { createElement } from 'react';
import { FileText } from 'lucide-react';
import { getDefaultItemDimensions } from '../../shared/domain/itemGeometry';
import { createNoteContent } from '../../shared/domain/noteContent';
import { BoardTool } from '../../frontend/tools/BoardTool';
import DocumentCard from '../../frontend/features/documents/DocumentCard';
import { ICON_SIZE } from '../../frontend/lib/uiScale';
import type { CardToolbarActivation, CardDefinition, CardMenuDefinition, CardSidebarDefinition, ToolContext, ToolItem } from '../../frontend/tools/cardConfiguration';
import { DocumentSelectedSidebar, DocumentEditingSidebar } from './documentViews';

export const documentToolbar = { id: 'document', label: 'Document', icon: FileText, iconClass: 'text-n-200', activate: ({ createDocument }: CardToolbarActivation) => createDocument?.() } as const;

export const documentMenu: CardMenuDefinition = { syncedCopy: true, rename: true, conversionLabel: 'Convert to Note' };

export const documentSidebar: CardSidebarDefinition = { hidesBackground: true,
  selected: slots => createElement(DocumentSelectedSidebar, slots),
  editing: slots => createElement(DocumentEditingSidebar, slots)
};

export class DocumentTool extends BoardTool {
  constructor() {
    super('document', 'Document', createElement(FileText, { size: ICON_SIZE.xl }));
  }

  getInitialData() {
    return { title: 'New Document', content: createNoteContent(), ...getDefaultItemDimensions(this.type) };
  }

  onDoubleClick(item: ToolItem, ctx: ToolContext) {
    ctx.onOpenFilePreview?.(item);
  }

}

export const documentCard: CardDefinition = { type: 'document', presentation: { selection: 'any', canComment: isDocumentDetailView, canReact: entry => entry.detailView === true }, component: DocumentCard, sidebar: documentSidebar, createTool: () => new DocumentTool(), menu: documentMenu, toolbar: [documentToolbar] };
