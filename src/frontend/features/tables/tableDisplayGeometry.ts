/**
 * Return the canvas display scale used to fit a table inside a column.
 * @param {number} canonicalWidth
 * @param {{availableWidth?:number,isColumnCard?:boolean}} [context]
 */
export const getTableColumnScale = (canonicalWidth, { availableWidth, isColumnCard } = {}) => (
  isColumnCard && Number.isFinite(availableWidth) && canonicalWidth > availableWidth
    ? Math.max(1, availableWidth) / canonicalWidth
    : 1
);

/**
 * Return a table width after the column-only display fit.
 * @param {number} canonicalWidth
 * @param {{availableWidth?:number,isColumnCard?:boolean}} [context]
 */
export const getTableDisplayWidth = (canonicalWidth, context = {}) => (
  canonicalWidth * getTableColumnScale(canonicalWidth, context)
);
