// Records loaded from SQLite and records prepared for persistence use this field.
// Newly created ordinary boards use board mode until the database default applies.
export const containerMode = board => board?.container_mode ?? 'board';
export const isColumnContainer = board => containerMode(board) === 'column';
export const isContainerPlacement = (item, board) => Boolean(board)
  && item?.type === containerMode(board);
