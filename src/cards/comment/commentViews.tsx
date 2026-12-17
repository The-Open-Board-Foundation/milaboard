import type { SidebarControlProps, CardSidebarSlots } from '../../frontend/tools/cardConfiguration';

function CommentCollapseControl({ presentation }: SidebarControlProps) {
  if (!presentation?.setCollapsed) return null;
  return <button type="button" data-note-toolbar
    aria-label={presentation.collapsed ? 'Expand comment thread' : 'Collapse comment thread'}
    title={presentation.collapsed ? 'Expand comment thread' : 'Collapse comment thread'}
    className="flex h-8 w-8 items-center justify-center rounded text-sm hover:bg-white/10"
    onClick={() => presentation.setCollapsed?.(!presentation.collapsed)}>{presentation.collapsed ? '+' : '−'}</button>;
}

export function CommentSelectedSidebar(slots: CardSidebarSlots) {
  return <>{slots.color}{slots.shared}<CommentCollapseControl presentation={slots.presentation} /></>;
}

export function CommentEditingSidebar(slots: CardSidebarSlots) {
  return <>{slots.shared}{slots.color}<CommentCollapseControl presentation={slots.presentation} />{slots.formatting}</>;
}
