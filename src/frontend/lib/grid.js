export const GRID_SIZE = 24;

export const snapToGrid = (value) => Math.round(value / GRID_SIZE) * GRID_SIZE;
