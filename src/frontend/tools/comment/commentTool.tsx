import { MessageSquare } from 'lucide-react';
import { getDefaultItemDimensions } from '../../../shared/domain/itemGeometry';
import { createCommentContent } from '../../../shared/domain/commentContent';
import { BoardTool } from '../BoardTool';
import CommentCard from '../../features/comments/CommentCard';
import { ICON_SIZE } from '../../lib/uiScale';
import { CommentToolbarIcon } from '../toolbarIcons';
import type { CardSidebarDefinition } from '../cardConfiguration';

export const commentToolbar = { type: 'comment', label: 'Comment', icon: CommentToolbarIcon, draggable: true, editOnCreate: true, available: true, accent: 'bg-tool-comment text-white' } as const;
export const commentSidebar: CardSidebarDefinition = {
  selected: slots => <>{slots.color}{slots.shared}<CommentCollapseControl presentation={slots.presentation} /></>,
  editing: slots => <>{slots.shared}{slots.color}<CommentCollapseControl presentation={slots.presentation} />{slots.formatting}</>
};

export function CommentCollapseControl({ presentation }: any) {
  if (!presentation?.setCollapsed) return null;
  return <button type="button" data-note-toolbar
    aria-label={presentation.collapsed ? 'Expand comment thread' : 'Collapse comment thread'}
    title={presentation.collapsed ? 'Expand comment thread' : 'Collapse comment thread'}
    className="flex h-8 w-8 items-center justify-center rounded text-sm hover:bg-white/10"
    onClick={() => presentation.setCollapsed(!presentation.collapsed)}>{presentation.collapsed ? '+' : '−'}</button>;
}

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
