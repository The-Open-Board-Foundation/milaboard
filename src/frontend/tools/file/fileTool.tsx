import { FileText } from 'lucide-react';
import { getDefaultItemDimensions } from '../../../shared/domain/itemGeometry';
import { FileCard } from '../../features/files/FileCard';
import { BoardTool } from '../BoardTool';

export class FileTool extends BoardTool {
  constructor() { super('file', 'File', <FileText size={20} />); }

  getInitialData() { return { ...getDefaultItemDimensions(this.type), width: 338, height: 103, attachmentId: null, title: '' }; }

  onDoubleClick() {}

  render(item: any, ctx: any) {
    const attachment = ctx.attachments instanceof Map
      ? ctx.attachments.get(item.data?.attachmentId)
      : ctx.attachments?.[item.data?.attachmentId];
    return <FileCard key={`${item.id}:${item.data?.attachmentId || ''}:${attachment?.createdAt || 'missing'}:${ctx.attachmentBasePath || ''}`} item={item} ctx={ctx} attachment={attachment} />;
  }
}
