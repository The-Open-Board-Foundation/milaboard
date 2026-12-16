import { createElement } from 'react';
import { cardCapabilities } from '../cardCapabilities';
import { LayoutTemplate } from 'lucide-react';
import { createBoardData } from '../../../shared/domain/containerContent';
import { getDefaultItemDimensions } from '../../../shared/domain/itemGeometry';
import { getAvailableBoardReferenceId } from '../../lib/boardReferences';
import { BoardTool } from '../BoardTool';
import { ICON_SIZE } from '../../lib/uiScale';
import { BoardToolbarIcon } from '../toolbarIcons';
import UnsortedBoardCard from '../../components/UnsortedBoardCard';
import type { CardDefinition, CardMenuDefinition, CardSidebarDefinition, ToolContext, ToolItem } from '../cardConfiguration';
import { BoardNodeCard, ShortcutCard } from './boardViews';

export const boardToolbar = { type: 'board', label: 'Board', icon: BoardToolbarIcon, draggable: true, editOnCreate: true, accent: 'bg-tool-blue text-white' } as const;

export const boardMenu: CardMenuDefinition = { boardReference: true, template: true };

export const shortcutMenu: CardMenuDefinition = { boardReference: true };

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

// Concrete Implementation: A Shortcut (alias pointing at another board)
// Reuses BoardNodeTool's render almost verbatim (same tile/label/count
// layout), but the child count is resolved from the *target* board and a
// small arrow badge marks the tile as a shortcut.
export class ShortcutTool extends BoardNodeTool {
  constructor() {
    super();
    this.type = 'shortcut';
    this.name = 'Shortcut';
  }

  getInitialData() {
    return { ...createBoardData(), targetBoardId: null, ...getDefaultItemDimensions(this.type) };
  }

  onDoubleClick(item: ToolItem, ctx: ToolContext) {
    const targetId = getAvailableBoardReferenceId(item, ctx.childCounts);
    if (targetId) ctx.openBoard?.(targetId);
  }

}

export const boardCard: CardDefinition = { type: 'board', capabilities: cardCapabilities.board, component: BoardNodeCard, unsortedComponent: UnsortedBoardCard, sidebar: boardSidebar, createTool: () => new BoardNodeTool(), menu: boardMenu, toolbar: boardToolbar };

export const shortcutCard: CardDefinition = { type: 'shortcut', capabilities: cardCapabilities.shortcut, component: ShortcutCard, unsortedComponent: UnsortedBoardCard, sidebar: boardSidebar, createTool: () => new ShortcutTool(), menu: shortcutMenu, hidden: true };
