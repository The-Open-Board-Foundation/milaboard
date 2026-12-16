import { COLUMN_CARD_FRAME } from '../../../shared/domain/columnCardGeometry';

type TableDisplayContext = { availableWidth?: number; isColumnCard?: boolean };

export const getTableFrameInset = ({ isColumnCard }: TableDisplayContext) => isColumnCard ? COLUMN_CARD_FRAME : 0;

/** Scale column widths to fit the grid inside the nested card frame. */
export const getTableColumnScale = (canonicalWidth: number, context: TableDisplayContext = {}) => {
  const { availableWidth, isColumnCard } = context;
  if (!isColumnCard || availableWidth === undefined || !Number.isFinite(availableWidth)) return 1;
  const innerWidth = Math.max(1, availableWidth - 2 * getTableFrameInset(context));
  return Math.min(1, innerWidth / canonicalWidth);
};
