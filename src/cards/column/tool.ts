import { getColumnBackgroundColor } from '../../shared/domain/itemColor';
import { createElement } from 'react';
import { createColumnData } from '../../shared/domain/containerContent';
import { Rows3 } from 'lucide-react';
import { ColumnToolbarIcon } from '../../frontend/tools/toolbarIcons';
import type { CardDefinition, CardSidebarDefinition, ToolContext, ToolItem } from '../../frontend/tools/cardConfiguration';
import { BoardTool } from '../../frontend/tools/BoardTool';
import { ICON_SIZE } from '../../frontend/lib/uiScale';
import { ColumnCard, ColumnSelectedSidebar, ColumnEditingSidebar } from './columnViews';

export const columnToolbar = { id: 'column', label: 'Column', icon: ColumnToolbarIcon } as const;

export const columnSidebar: CardSidebarDefinition = {
  supportsBackground: true,
  selected: slots => createElement(ColumnSelectedSidebar, slots),
  editing: slots => createElement(ColumnEditingSidebar, slots)
};

// Concrete Implementation: A Column (stacks cards vertically)
export class ColumnTool extends BoardTool {
  constructor() {
    super('column', 'Column', createElement(Rows3, { size: ICON_SIZE.xl }));
  }

  getInitialData() {
    return createColumnData();
  }

  onDoubleClick(item: ToolItem, ctx: ToolContext) {
    ctx.setEditing?.(true);
  }

}

export const columnCard: CardDefinition = { type: 'column', presentation: { selection: 'root', sidebarRename: true, background: data => getColumnBackgroundColor(data.backgroundColor) }, component: ColumnCard, sidebar: columnSidebar, menu: { sidebar: 'root' }, createTool: () => new ColumnTool(), editOnCreate: true, toolbar: [columnToolbar] };
