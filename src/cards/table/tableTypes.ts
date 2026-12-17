import type { ItemData, ToolItem, UpdateItemData } from '../../frontend/tools/cardConfiguration';
import type { NoteNode } from '../../frontend/features/notes/noteTypes';

export interface TableRow {
  id: string;
  height: number;
}

export interface TableColumn {
  id: string;
  width: number;
}

/** Formatting fields stored on number, currency, percentage, or date cells. */
export interface TableCellFormat {
  [key: string]: unknown;
  decimals?: number | null;
  useGrouping?: boolean;
  currency?: string;
  currencyDisplay?: string;
  accountingStyle?: boolean;
  dateFormat?: string;
  timeFormat?: string;
}

/** Fields stored on a table cell. */
export interface TableCell {
  [key: string]: unknown;
  content?: NoteNode;
  type?: string;
  format?: TableCellFormat;
  backgroundColor?: string | null;
  textAlign?: string;
  verticalAlign?: string;
  emptyBold?: boolean;
  emptyTextColor?: string;
  emptyHighlight?: string;
  autoValueType?: string;
}

export interface TableData extends ItemData {
  rows: TableRow[];
  columns: TableColumn[];
  cells?: Record<string, Record<string, TableCell>>;
}

/** The cell that is open for editing. */
export interface EditingCell {
  rowIndex: number;
  columnIndex: number;
  rowId: string;
  columnId: string;
  baselineCell: string | null;
  formulaEntry?: boolean;
  typedReplacement?: boolean;
  today: string;
  locale: string;
}

/** The newest props, so late callbacks can check that they are still current. */
export interface TableLatestState {
  item: ToolItem;
  data: TableData;
  selected: unknown;
  editing: EditingCell | null;
  editingMetadata: string | null;
  draft: unknown;
  draftEmptyTextStyle: unknown;
  readOnly: boolean | undefined;
  updateItemData: UpdateItemData;
  setItemEditing: (editing: boolean) => void;
  itemPresentationKey: string | undefined;
  isSelected: boolean | undefined;
}

/** The cells a selection covers, as row and column indexes. */
export interface SelectionBounds {
  startRow: number;
  endRow: number;
  startColumn: number;
  endColumn: number;
  focusRow: number;
  focusColumn: number;
}

/** One change to one cell. */
export interface TableCellPatch {
  rowId: string;
  columnId: string;
  patch: TableCell;
  replace?: boolean;
}

/** Item data of a table card. Rows and columns exist; validateTableContent checks the rest. */
export const asTableData = (data: ItemData): TableData => data as TableData;

/** A thrown value. Most are an Error, so the message is read with a check. */
export const errorMessage = (error: unknown, fallback: string): string => (
  error instanceof Error && error.message ? error.message : fallback
);
