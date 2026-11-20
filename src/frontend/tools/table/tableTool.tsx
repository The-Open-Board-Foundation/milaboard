import { createTableContent } from '../../../shared/domain/tableContent';
import { BoardTool } from '../BoardTool';
import TablePreview from './TablePreview';
import LazyTableCardRenderer from '../../features/tables/LazyTableCard';
import { Table2 } from 'lucide-react';
import type { CardProps, CardDefinition, CardSidebarDefinition, ToolContext, ToolItem } from '../cardConfiguration';

import TableCellToolbar from '../../features/tables/TableCellToolbar';
import TableMetadataToolbar from '../../features/tables/TableMetadataToolbar';

export const tableToolbar = { type: 'table', label: 'Table', icon: Table2, draggable: true, editOnCreate: true, available: true } as const;
export const tableSidebar: CardSidebarDefinition = { colorControl: 'none',
  selected: slots => slots.presentation.cellSelected ? <>{slots.reaction}<TableCellToolbar presentation={slots.presentation} /></> : <>{slots.shared}<TableMetadataToolbar presentation={slots.presentation} /></>,
  editing: slots => <>{slots.mode === 'table-title' && <TableMetadataToolbar presentation={slots.presentation} />}{slots.mode === 'table' && <TableCellToolbar presentation={slots.presentation} />}{slots.reaction}{slots.formatting}</>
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

export function TableCardView({ item, ctx }: CardProps) {
  if (ctx?.isTrashPreview) return <TablePreview item={item} ctx={ctx} />;
  if (ctx?.isPreview) return <TablePreview item={item} ctx={ctx} ghost />;
  return <LazyTableCardRenderer item={item} ctx={ctx} />;
}

export const tableCard: CardDefinition = { type: 'table', component: TableCardView, sidebar: tableSidebar, createTool: () => new TableTool(), toolbar: tableToolbar };
