export const DEFAULT_BOARD_TITLE = 'New Board';
export const DEFAULT_COLUMN_TITLE = 'New Column';

// Store only entered text. A visible default is not a saved title or search text.
// An explicit title such as "New Column" remains ordinary user content.
export const storedContainerTitle = (value: unknown) => typeof value === 'string' ? value : '';
export const getBoardTitle = (value: unknown) => storedContainerTitle(value).trim() ? storedContainerTitle(value) : DEFAULT_BOARD_TITLE;
export const getColumnTitle = (value: unknown) => storedContainerTitle(value).trim() ? storedContainerTitle(value) : DEFAULT_COLUMN_TITLE;
