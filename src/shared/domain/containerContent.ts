import { getDefaultItemDimensions } from './itemGeometry';
import { BOARD_TITLE_COLOR_VALUES } from './labelColor';

export const DEFAULT_BOARD_TITLE = 'New Board';
export const DEFAULT_COLUMN_TITLE = 'New Column';
export const DEFAULT_BOARD_COLOR = '#808080';
export const DEFAULT_BOARD_ICON = 'pen';

export const BOARD_PICKER_COLORS = Object.freeze([
  '#808080', '#4b4b4b', '#62dbc8', '#7cd651', '#d58558',
  '#ffd14d', '#ff8d48', '#ff5757', '#ff6ed4', '#ad6fff', '#4ebafd', '#5882f8'
]);

export const BOARD_COLOR_OPTIONS = Object.freeze([
  DEFAULT_BOARD_COLOR, '#d15ce7', '#91bfd9', '#f0a08e', '#f59e0b', '#22c55e', '#3b82f6', '#64748b'
]);
export const BOARD_COLOR_VALUES = Object.freeze([...new Set<string>([...BOARD_COLOR_OPTIONS, ...BOARD_TITLE_COLOR_VALUES])]);
export const BOARD_ICON_OPTIONS = Object.freeze([
  Object.freeze({ value: 'pen', label: 'Sketch' }),
  Object.freeze({ value: 'folder', label: 'Folder' }),
  Object.freeze({ value: 'layout', label: 'Board' }),
  Object.freeze({ value: 'gamepad', label: 'Game' }),
  Object.freeze({ value: 'briefcase', label: 'Project' }),
  Object.freeze({ value: 'calendar', label: 'Schedule' }),
  Object.freeze({ value: 'palette', label: 'Design' }),
  Object.freeze({ value: 'book', label: 'Reading' }),
  Object.freeze({ value: 'graduation', label: 'Learning' }),
  Object.freeze({ value: 'map', label: 'Travel' }),
  Object.freeze({ value: 'camera', label: 'Photography' }),
  Object.freeze({ value: 'music', label: 'Music' })
]);

// Store only entered text. A visible default is not a saved title or search text.
// An explicit title such as "New Column" remains ordinary user content.
export const storedContainerTitle = (value: unknown) => typeof value === 'string' ? value : '';
export const getBoardTitle = (value: unknown) => storedContainerTitle(value).trim() ? storedContainerTitle(value) : DEFAULT_BOARD_TITLE;
export const getColumnTitle = (value: unknown) => storedContainerTitle(value).trim() ? storedContainerTitle(value) : DEFAULT_COLUMN_TITLE;

export const createBoardData = (): { label: string; color: string; icon: string; width: number; height: number; autoColorIndex?: number; secondaryColor?: string; [key: string]: unknown } => ({
  label: '', color: DEFAULT_BOARD_COLOR, icon: DEFAULT_BOARD_ICON,
  ...getDefaultItemDimensions('board')
});

export const createColumnData = () => ({
  title: '', cards: [], collapsed: false, ...getDefaultItemDimensions('column')
});

export const MAX_BOARD_COVER_IMAGE_URL_LENGTH = 2048;

export const isValidBoardCoverImageUrl = (value: unknown): value is string => {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_BOARD_COVER_IMAGE_URL_LENGTH) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
};

export const resolveBoardCoverImageUrl = (
  data: { coverAttachmentId?: unknown; coverImage?: unknown } | null | undefined,
  attachmentBasePath?: string | null
): string | null => {
  if (!data) return null;
  if (typeof data.coverAttachmentId === 'string' && data.coverAttachmentId && attachmentBasePath) {
    return `${attachmentBasePath}/${encodeURIComponent(data.coverAttachmentId)}`;
  }
  if (isValidBoardCoverImageUrl(data.coverImage)) {
    return data.coverImage.trim();
  }
  return null;
};
