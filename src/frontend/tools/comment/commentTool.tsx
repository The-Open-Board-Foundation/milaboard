import { MessageSquare } from 'lucide-react';
import { getDefaultItemDimensions } from '../../../shared/domain/itemGeometry';
import { createCommentContent } from '../../../shared/domain/commentContent';
import { BoardTool } from '../BoardTool';
import CommentCard from '../../features/comments/CommentCard';
import { ICON_SIZE } from '../../lib/uiScale';

export class CommentTool extends BoardTool {
  constructor() {
    super('comment', 'Comment', <MessageSquare size={ICON_SIZE.xl} />);
  }

  getInitialData() {
    return { ...createCommentContent(), ...getDefaultItemDimensions(this.type) };
  }

  onDoubleClick(item: any, ctx: any) {
    if (!Array.isArray(item.data?.messages) || item.data.messages.length === 0) ctx.setEditing?.(true);
  }

  render(item: any, ctx: any) {
    return <CommentCard item={item} ctx={ctx} />;
  }
}
