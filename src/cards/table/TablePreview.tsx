import { tableCellBackground } from '../../frontend/features/tables/tableCellBackground';
import type { ToolContext, ToolItem } from '../../frontend/tools/cardConfiguration';
import type { TableColumn, TableRow } from '../../frontend/features/tables/tableTypes';
import { lazy, Suspense } from 'react';
import { getTableDimensions } from '../../shared/domain/tableContent';
import { getTableColumnScale, getTableFrameInset } from '../../frontend/features/tables/tableDisplayGeometry';
import '../../frontend/features/tables/tables.css';



const TrashTableContentPreview = lazy(() => import('./TrashTableContentPreview'));

function TableShapePreview({ item, ctx, ghost }: { item: ToolItem; ctx: ToolContext; ghost?: boolean }) {
  const data = item?.data || {};
  const dimensions = getTableDimensions(data);
  const columnScale = getTableColumnScale(dimensions.width, ctx);
  const frameInset = getTableFrameInset(ctx);
  const displayWidth = dimensions.width * columnScale + 2 * frameInset;
  const rows = ghost && Array.isArray(data.rows) ? data.rows : [];
  const columns = ghost && Array.isArray(data.columns) ? data.columns : [];

  return <div aria-hidden={ghost ? 'true' : undefined} role={ghost ? undefined : 'status'} aria-label={ghost ? undefined : 'Loading table'} aria-busy={ghost ? undefined : true}
    className={`table-card table-preview ${frameInset ? 'table-card-column mila-card-inset' : 'mila-card-framed'}`} style={{ width: displayWidth, minHeight: dimensions.height + 2 * frameInset, pointerEvents: 'none' }}>
    {ghost && rows.length > 0 && columns.length > 0 && <div className="table-grid" style={{
      gridTemplateColumns: columns.map((column: TableColumn) => `${column.width * columnScale}px`).join(' '),
      gridTemplateRows: rows.map((row: TableRow) => `${row.height}px`).join(' ')
    }}>
      {rows.map((row: TableRow, rowIndex: number) => <div className="table-grid-row" key={row.id}>
        {columns.map((column: TableColumn) => {
          const cell = data.cells?.[row.id]?.[column.id] || {};
          return <div key={column.id} className="table-cell table-preview-cell" style={{
            width: column.width * columnScale,
            minHeight: row.height,
            backgroundColor: tableCellBackground(cell, rowIndex) || undefined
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
