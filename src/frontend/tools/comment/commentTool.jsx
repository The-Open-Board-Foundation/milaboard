import { MessageSquare } from 'lucide-react';
import { getDefaultItemDimensions } from '../../../shared/domain/itemGeometry.js';
import { createCommentContent } from '../../../shared/domain/commentContent.js';
import { BoardTool } from '../BoardTool.js';
import CommentCard from '../../features/comments/CommentCard.jsx';

export class CommentTool extends BoardTool {
  constructor() {
    super('comment', 'Comment', <MessageSquare size={20} />);
  }

  getInitialData() {
    return { ...createCommentContent(), ...getDefaultItemDimensions(this.type) };
  }

  onDoubleClick(item, ctx) {
    if (!Array.isArray(item.data?.messages) || item.data.messages.length === 0) ctx.setEditing?.(true);
  }

  render(item, ctx) {
    return <CommentCard item={item} ctx={ctx} />;
  }
}
