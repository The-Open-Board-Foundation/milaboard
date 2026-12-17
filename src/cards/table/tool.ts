import { createElement } from 'react';
import { createTableContent } from '../../shared/domain/tableContent';
import { BoardTool } from '../../frontend/tools/BoardTool';
import { Table2 } from 'lucide-react';
import type { CardDefinition, CardSidebarDefinition, ToolContext, ToolItem } from '../../frontend/tools/cardConfiguration';
import { TableCardView, TableSelectedSidebar, TableEditingSidebar } from './tableViews';

export const tableToolbar = { id: 'table', label: 'Table', icon: Table2, available: true } as const;

export const tableSidebar: CardSidebarDefinition = { colorControl: 'none',
  selected: slots => createElement(TableSelectedSidebar, slots),
  editing: slots => createElement(TableEditingSidebar, slots)
};

export class TableTool extends BoardTool {
  constructor() {
    super('table', 'Table', null);
  }

  getInitialData() {
    return createTableContent();
  }

  onDoubleClick(_item: ToolItem, ctx: ToolContext) {
    if (!ctx?.readOnly) ctx?.setEditing?.(true);
  }

}

export const tableCard: CardDefinition = { type: 'table', presentation: { selection: 'any', finishEditing: entry => entry.finishEditing?.() }, component: TableCardView, sidebar: tableSidebar, menu: { sidebar: 'any' }, createTool: () => new TableTool(), editOnCreate: true, toolbar: [tableToolbar] };
