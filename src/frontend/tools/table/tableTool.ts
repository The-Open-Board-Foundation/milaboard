import { createElement } from 'react';
import { createTableContent } from '../../../shared/domain/tableContent';
import { BoardTool } from '../BoardTool';
import { Table2 } from 'lucide-react';
import type { CardDefinition, CardSidebarDefinition, ToolContext, ToolItem } from '../cardConfiguration';
import { TableCardView, TableSelectedSidebar, TableEditingSidebar } from './tableViews';

export const tableToolbar = { type: 'table', label: 'Table', icon: Table2, draggable: true, editOnCreate: true, available: true } as const;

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

export const tableCard: CardDefinition = { type: 'table', component: TableCardView, sidebar: tableSidebar, createTool: () => new TableTool(), toolbar: tableToolbar };
