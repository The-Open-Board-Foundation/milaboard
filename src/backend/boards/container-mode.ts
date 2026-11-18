// Records loaded from SQLite and records prepared for persistence use this field.
// Newly created ordinary boards use board mode until the database default applies.
export const containerMode = (board: any) => board?.container_mode ?? 'board';
export const isColumnContainer = (board: any) => containerMode(board) === 'column';
export const isContainerPlacement = (item: any, board: any) => Boolean(board)
  && item?.type === containerMode(board);
