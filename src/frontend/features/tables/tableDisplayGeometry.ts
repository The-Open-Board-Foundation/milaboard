import { COLUMN_CARD_FRAME, getColumnTableWidth } from '../../../shared/domain/columnCardGeometry';

type TableDisplayContext = { availableWidth?: number; isColumnCard?: boolean };

export const getTableFrameInset = ({ isColumnCard }: TableDisplayContext) => isColumnCard ? COLUMN_CARD_FRAME : 0;

/** Fill a nested row while preserving overflow for wider tables. */
export const getTableColumnScale = (canonicalWidth: number, context: TableDisplayContext = {}) => {
  const { availableWidth, isColumnCard } = context;
  if (!isColumnCard || availableWidth === undefined || !Number.isFinite(availableWidth) || canonicalWidth <= 0) return 1;
  const innerWidth = getColumnTableWidth(canonicalWidth, availableWidth) - 2 * getTableFrameInset(context);
  return innerWidth / canonicalWidth;
};
