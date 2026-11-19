import { FileText } from 'lucide-react';
import { getDefaultItemDimensions } from '../../../shared/domain/itemGeometry';
import { createNoteContent } from '../../../shared/domain/noteContent';
import { BoardTool } from '../BoardTool';
import DocumentCard from '../../features/documents/DocumentCard';
import { ICON_SIZE } from '../../lib/uiScale';

export class DocumentTool extends BoardTool {
  constructor() {
    super('document', 'Document', <FileText size={ICON_SIZE.xl} />);
  }

  getInitialData() {
    return { title: 'New Document', content: createNoteContent(), ...getDefaultItemDimensions(this.type) };
  }

  onDoubleClick(item: any, ctx: any) {
    ctx.onOpenFilePreview?.(item);
  }

  render(item: any, ctx: any) {
    return <DocumentCard item={item} ctx={ctx} />;
  }
}
