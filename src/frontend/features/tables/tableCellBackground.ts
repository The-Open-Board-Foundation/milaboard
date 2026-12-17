import { TABLE_HEADER_BACKGROUND } from '../../../shared/domain/tableContent';
import type { TableCell } from './tableTypes';

// Saved tables identify the initial header by its first-row fill and bold setting.
export function tableCellBackground(cell: TableCell, rowIndex: number) {
  return rowIndex === 0 && cell.emptyBold && cell.backgroundColor === TABLE_HEADER_BACKGROUND
    ? `var(--mila-table-header-bg, ${TABLE_HEADER_BACKGROUND})`
    : cell.backgroundColor;
}
