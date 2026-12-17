import { createElement } from 'react';
import { MessageSquare } from 'lucide-react';
import { getDefaultItemDimensions } from '../../shared/domain/itemGeometry';
import { createCommentContent } from '../../shared/domain/commentContent';
import { BoardTool } from '../../frontend/tools/BoardTool';
import CommentCard from '../../frontend/features/comments/CommentCard';
import { ICON_SIZE } from '../../frontend/lib/uiScale';
import { CommentToolbarIcon } from '../../frontend/tools/toolbarIcons';
import type { CardDefinition, CardSidebarDefinition, ToolContext, ToolItem } from '../../frontend/tools/cardConfiguration';
import { CommentSelectedSidebar, CommentEditingSidebar } from './commentViews';

export const commentToolbar = { attachComment: true, id: 'comment', label: 'Comment', icon: CommentToolbarIcon, available: true, accent: 'bg-tool-comment text-white' } as const;

export const commentSidebar: CardSidebarDefinition = {
  selected: slots => createElement(CommentSelectedSidebar, slots),
  editing: slots => createElement(CommentEditingSidebar, slots)
};

export class CommentTool extends BoardTool {
  constructor() {
    super('comment', 'Comment', createElement(MessageSquare, { size: ICON_SIZE.xl }));
  }

  getInitialData() {
    return { ...createCommentContent(), ...getDefaultItemDimensions(this.type) };
  }

  onDoubleClick(item: ToolItem, ctx: ToolContext) {
    if (!Array.isArray(item.data?.messages) || item.data.messages.length === 0) ctx.setEditing?.(true);
  }

}

export const commentCard: CardDefinition = { type: 'comment', presentation: { selection: 'any', canCollapse: entry => !entry.containerId }, component: CommentCard, sidebar: commentSidebar, createTool: () => new CommentTool(), editOnCreate: true, toolbar: [commentToolbar] };
