import { tableCellBackground } from '../../frontend/features/tables/tableCellBackground';
import type { ToolContext, ToolItem } from '../../frontend/tools/cardConfiguration';
import type { TableColumn, TableData, TableRow } from '../../frontend/features/tables/tableTypes';
import { formatTableCellValue } from '../../frontend/features/tables/tableCellFormatting';
import { getTableDimensions, TABLE_DEFAULT_ROW_HEIGHT, validateTableContent } from '../../shared/domain/tableContent';
import { getTableCellPresentation } from '../../frontend/features/tables/tableCellPresentation';
import NoteContentView from '../../frontend/features/notes/NoteContentView';
import useTableFormulaValues from '../../frontend/features/tables/useTableFormulaValues';
import '../../frontend/features/tables/tables.css';
import { resolveTableLocale } from '../../shared/domain/tableLocale';
import { getTrashTablePreviewScale } from '../../frontend/features/trash/trashTablePreviewScale';



const MAX_PREVIEW_ROWS = 24;
const MAX_PREVIEW_COLUMNS = 12;

export default function TrashTableContentPreview({ item, ctx }: { item: ToolItem; ctx: ToolContext }) {
  const tableLocale = resolveTableLocale(ctx?.tableLocale);
  // Saved table data. validateTableContent checks it below.
  const data = (item?.data || {}) as TableData;
  const tableError = validateTableContent(data);
  const dimensions = getTableDimensions(data);
  const availableWidth = ctx?.isColumnCard && ctx.availableWidth && ctx.availableWidth > 0
    ? ctx.availableWidth : dimensions.width;
  const zoom = getTrashTablePreviewScale(dimensions.width, availableWidth);
  const widthClipped = dimensions.width * zoom > availableWidth + 0.5;
  const rows = tableError ? [] : data.rows.slice(0, MAX_PREVIEW_ROWS);
  const columns = tableError ? [] : data.columns.slice(0, MAX_PREVIEW_COLUMNS);
  const formulas = useTableFormulaValues(data, item?.id);
  const clipped = !tableError && (data.rows.length > rows.length || data.columns.length > columns.length);

  if (tableError) return <div className="table-card table-card-error" role="status">Table details are unavailable.</div>;

  const card = <div className="table-card table-preview table-trash-preview" style={{ width: dimensions.width, zoom, pointerEvents: 'none' }}>
    {data.showTitle === true && <div className="table-metadata-title table-metadata-title-text">
      {data.title || <span className="table-metadata-placeholder">New Table</span>}
    </div>}
    {clipped && <div className="table-trash-preview-clipped">Preview is limited to {rows.length} rows and {columns.length} columns.</div>}
    <div className="table-grid" role="table" aria-label={data.title || 'Table'} style={{
      gridTemplateColumns: columns.map((column: TableColumn) => `${column.width}px`).join(' '),
      gridTemplateRows: rows.map((row: TableRow) => `${row.height || TABLE_DEFAULT_ROW_HEIGHT}px`).join(' ')
    }}>
      {rows.map((row: TableRow, rowIndex: number) => <div className="table-grid-row" role="row" key={row.id}>
        {columns.map((column: TableColumn) => {
          const cell = data.cells?.[row.id]?.[column.id] || {};
          const { value, hasScalarValue, textStyleCss, formulaPending } = getTableCellPresentation(
            cell, formulas.values?.[row.id]?.[column.id], formulas.pending
          );
          const verticalAlign = cell.verticalAlign || 'top';
          const justifyContent = verticalAlign === 'bottom' ? 'flex-end' : verticalAlign === 'middle' ? 'center' : 'flex-start';
          const checked = Boolean(value.value);
          return <div key={column.id} role="cell" className={`table-cell table-preview-cell table-cell-align-${cell.textAlign || 'left'}`}
            style={{ width: column.width, minHeight: row.height || TABLE_DEFAULT_ROW_HEIGHT,
              backgroundColor: tableCellBackground(cell, rowIndex) || 'var(--mila-card-bg)', justifyContent }}>
            {(cell.type || 'auto') === 'checkbox'
              ? <span className="table-checkbox" aria-label={checked ? 'Checked' : 'Not checked'}><span aria-hidden="true" className={checked ? 'table-checkbox-checked' : ''}>{checked ? '✓' : ''}</span></span>
              : <div className={`table-cell-value ${value.error ? 'table-cell-error' : ''}`}>
                {formulaPending ? '…' : hasScalarValue
                  ? <span style={textStyleCss}>{formatTableCellValue(cell, value, tableLocale)}</span>
                  : <NoteContentView data={cell} />}
              </div>}
          </div>;
        })}
      </div>)}
    </div>
    {data.showCaption === true && data.caption && <div className="table-metadata-caption table-metadata-caption-view"><NoteContentView data={{ content: data.caption }} /></div>}
  </div>;
  return widthClipped ? <div className="w-full overflow-hidden">
    {card}
    <div className="table-trash-preview-clipped">Table content clipped to preview width.</div>
  </div> : card;
}
