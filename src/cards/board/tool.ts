import { selectBoardAutoColor } from '../../shared/domain/boardAutoColor';
import type { ItemData, ToolbarDestination } from '../../frontend/tools/cardConfiguration';
import { createElement } from 'react';
import { LayoutTemplate } from 'lucide-react';
import { createBoardData } from '../../shared/domain/containerContent';
import { BoardTool } from '../../frontend/tools/BoardTool';
import { ICON_SIZE } from '../../frontend/lib/uiScale';
import { BoardToolbarIcon } from '../../frontend/tools/toolbarIcons';
import UnsortedBoardCard from '../../frontend/components/UnsortedBoardCard';
import type { CardDefinition, CardMenuDefinition, CardSidebarDefinition, ToolContext, ToolItem } from '../../frontend/tools/cardConfiguration';
import { BoardNodeCard } from './boardViews';

export const boardToolbar = { destinationDefaults: (data: ItemData, destination: ToolbarDestination) =>
  data.label?.trim() ? selectBoardAutoColor({ ...destination, title: data.label }) : {}, id: 'board', label: 'Board', icon: BoardToolbarIcon, accent: 'bg-tool-blue text-white' } as const;

export const boardMenu: CardMenuDefinition = { boardReference: true, template: true };

export const boardSidebar: CardSidebarDefinition = { selected: slots => slots.extra, editing: slots => slots.extra };

// Concrete Implementation: A Nested Board Node
export class BoardNodeTool extends BoardTool {
  constructor() {
    super('board', 'Board', createElement(LayoutTemplate, { size: ICON_SIZE.xl }));
  }

  getInitialData() {
    return createBoardData();
  }

  onDoubleClick(item: ToolItem, ctx: ToolContext) {
    ctx.openBoard?.(item.id);
  }

}

export const boardCard: CardDefinition = { type: 'board', component: BoardNodeCard, unsortedComponent: UnsortedBoardCard, sidebar: boardSidebar, createTool: () => new BoardNodeTool(), menu: boardMenu, editOnCreate: true, toolbar: [boardToolbar] };
