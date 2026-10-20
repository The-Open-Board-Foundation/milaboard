import { FileText } from 'lucide-react';
import { getDefaultItemDimensions } from '../../../shared/domain/itemGeometry.js';
import { createNoteContent } from '../../../shared/domain/noteContent.js';
import { BoardTool } from '../BoardTool.js';
import DocumentCard from '../../features/documents/DocumentCard.jsx';

export class DocumentTool extends BoardTool {
  constructor() {
    super('document', 'Document', <FileText size={20} />);
  }

  getInitialData() {
    return { title: 'New Document', content: createNoteContent(), ...getDefaultItemDimensions(this.type) };
  }

  onDoubleClick(item, ctx) {
    ctx.onOpenFilePreview?.(item);
  }

  render(item, ctx) {
    return <DocumentCard item={item} ctx={ctx} />;
  }
}
