import TableCellToolbar from '../../features/tables/TableCellToolbar';
import TableMetadataToolbar from '../../features/tables/TableMetadataToolbar';
import TablePreview from './TablePreview';
import LazyTableCardRenderer from '../../features/tables/LazyTableCard';
import type { CardProps, CardSidebarSlots } from '../cardConfiguration';

export function TableCardView({ item, ctx }: CardProps) {
  if (ctx?.isTrashPreview) return <TablePreview item={item} ctx={ctx} />;
  if (ctx?.isPreview) return <TablePreview item={item} ctx={ctx} ghost />;
  return <LazyTableCardRenderer item={item} ctx={ctx} />;
}

export function TableSelectedSidebar(slots: CardSidebarSlots) {
  return slots.presentation.cellSelected ? <>{slots.reaction}<TableCellToolbar presentation={slots.presentation} /></> : <>{slots.shared}<TableMetadataToolbar presentation={slots.presentation} /></>;
}

export function TableEditingSidebar(slots: CardSidebarSlots) {
  return <>{slots.mode === 'table-title' && <TableMetadataToolbar presentation={slots.presentation} />}{slots.mode === 'table' && <TableCellToolbar presentation={slots.presentation} />}{slots.reaction}{slots.formatting}</>;
}
