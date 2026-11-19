import type { ToolContext, ToolItem } from '../cardConfiguration';
import { lazy, Suspense } from 'react';
import { getTableDimensions } from '../../../shared/domain/tableContent';
import { getTableDisplayWidth } from '../../features/tables/tableDisplayGeometry';
import '../../features/tables/tables.css';

interface TableAxis { id: string; width: number; height?: number; [key: string]: any }


const TrashTableContentPreview = lazy(() => import('./TrashTableContentPreview'));

function TableShapePreview({ item, ctx, ghost }: { item: ToolItem; ctx: ToolContext; ghost?: boolean }) {
  const data = item?.data || {};
  const dimensions = getTableDimensions(data);
  const displayWidth = getTableDisplayWidth(dimensions.width, ctx);
  const columnScale = dimensions.width > 0 ? displayWidth / dimensions.width : 1;
  const rows = ghost && Array.isArray(data.rows) ? data.rows : [];
  const columns = ghost && Array.isArray(data.columns) ? data.columns : [];

  return <div aria-hidden={ghost ? 'true' : undefined} role={ghost ? undefined : 'status'} aria-label={ghost ? undefined : 'Loading table'} aria-busy={ghost ? undefined : true}
    className="table-card table-preview" style={{ width: displayWidth, minHeight: dimensions.height, pointerEvents: 'none' }}>
    {ghost && rows.length > 0 && columns.length > 0 && <div className="table-grid" style={{
      gridTemplateColumns: columns.map((column: TableAxis) => `${column.width * columnScale}px`).join(' '),
      gridTemplateRows: rows.map((row: TableAxis) => `${row.height}px`).join(' ')
    }}>
      {rows.map((row: TableAxis) => <div className="table-grid-row" key={row.id}>
        {columns.map((column: TableAxis) => {
          const cell = data.cells?.[row.id]?.[column.id] || {};
          return <div key={column.id} className="table-cell table-preview-cell" style={{
            width: column.width * columnScale,
            minHeight: row.height,
            ...(cell.backgroundColor ? { backgroundColor: cell.backgroundColor } : {})
          }} />;
        })}
      </div>)}
    </div>}
  </div>;
}

/** Lightweight shape for drag ghosts and the lazy table loading fallback. */
export default function TablePreview({ item, ctx, ghost = false }: { item: ToolItem; ctx: ToolContext; ghost?: boolean }) {
  if (ctx?.isTrashPreview && !ghost) {
    return <Suspense fallback={<TableShapePreview item={item} ctx={ctx} ghost={false} />}>
      <TrashTableContentPreview item={item} ctx={ctx} />
    </Suspense>;
  }
  return <TableShapePreview item={item} ctx={ctx} ghost={ghost} />;
}
