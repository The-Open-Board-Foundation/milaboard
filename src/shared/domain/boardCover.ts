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
