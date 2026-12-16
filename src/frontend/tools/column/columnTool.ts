import { createElement } from 'react';
import { createColumnData } from '../../../shared/domain/containerContent';
import { Rows3 } from 'lucide-react';
import { ColumnToolbarIcon } from '../toolbarIcons';
import type { CardDefinition, CardSidebarDefinition, ToolContext, ToolItem } from '../cardConfiguration';
import { BoardTool } from '../BoardTool';
import { ICON_SIZE } from '../../lib/uiScale';
import { ColumnCard, ColumnSelectedSidebar, ColumnEditingSidebar } from './columnViews';

export const columnToolbar = { type: 'column', label: 'Column', icon: ColumnToolbarIcon, draggable: true, editOnCreate: true } as const;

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

export const columnCard: CardDefinition = { type: 'column', component: ColumnCard, sidebar: columnSidebar, createTool: () => new ColumnTool(), toolbar: columnToolbar };
