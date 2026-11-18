/** Convert a fixed interface measurement to a size that follows the UI scale. */
export const uiPx = (value: any) => `calc(${value}px * var(--mila-ui-scale))`;
