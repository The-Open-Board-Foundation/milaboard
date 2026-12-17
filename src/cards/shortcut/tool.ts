import { createBoardData } from '../../shared/domain/containerContent';
import { getDefaultItemDimensions } from '../../shared/domain/itemGeometry';
import { getAvailableBoardReferenceId } from '../../frontend/lib/boardReferences';
import UnsortedBoardCard from '../../frontend/components/UnsortedBoardCard';
import type { CardDefinition, CardMenuDefinition, ToolContext, ToolItem } from '../../frontend/tools/cardConfiguration';
import { ShortcutCard } from '../board/boardViews';
import { BoardNodeTool, boardSidebar } from '../board/tool';

export const shortcutMenu: CardMenuDefinition = { boardReference: true };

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

export const shortcutCard: CardDefinition = { type: 'shortcut', component: ShortcutCard, unsortedComponent: UnsortedBoardCard, sidebar: boardSidebar, createTool: () => new ShortcutTool(), menu: shortcutMenu, hidden: true };
