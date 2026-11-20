/**
 * Return the canvas display scale used to fit a table inside a column.
 */
export const getTableColumnScale = (canonicalWidth: number, { availableWidth, isColumnCard }: { availableWidth?: number; isColumnCard?: boolean } = {}) => (
  isColumnCard && availableWidth !== undefined && Number.isFinite(availableWidth) && canonicalWidth > availableWidth
    ? Math.max(1, availableWidth) / canonicalWidth
    : 1
);

/**
 * Return a table width after the column-only display fit.
 */
export const getTableDisplayWidth = (canonicalWidth: number, context: {availableWidth?:number,isColumnCard?:boolean} = {}) => (
  canonicalWidth * getTableColumnScale(canonicalWidth, context)
);
