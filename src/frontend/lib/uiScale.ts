/** Convert a fixed interface measurement to a size that follows the UI scale. */
export const uiPx = (value: any) => `calc(${value}px * var(--mila-ui-scale))`;

// Icon sizes in px. Use these instead of numbers on icon components.
export const ICON_SIZE = { sm: 14, md: 16, lg: 18, xl: 20 } as const;
