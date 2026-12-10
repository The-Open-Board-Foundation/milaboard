const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;
const VIMEO_ID_PATTERN = /^[0-9]{1,20}$/;
const VIMEO_HASH_PATTERN = /^[A-Za-z0-9]{1,64}$/;
const MAX_MEDIA_DIMENSION = 16_384;
const ALLOWED_MEDIA_KEYS = new Set<string>(['provider', 'videoId', 'width', 'height', 'originalWidth', 'originalHeight', 'hash']);

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);

const readVimeoHash = (url: URL) => {
  const queryHashes = url.searchParams.getAll('h');
  if (queryHashes.length > 1) return { valid: false };
  let pathHash;
  const segments = url.pathname.split('/').filter(Boolean);
  if (segments.length === 2 && segments[0] !== 'video') {
    pathHash = segments[1];
  }
  if (pathHash && queryHashes.length) return { valid: false };
  const hash = queryHashes[0] || pathHash;
  if (hash && !VIMEO_HASH_PATTERN.test(hash)) return { valid: false };
  return { valid: true, ...(hash ? { hash } : {}) };
};

/** Parse only supported public video URL shapes. Embed URLs are always generated separately. */
const parseYoutubeUrl = (url: URL, hostname: string) => {
  let videoId;
  const segments = url.pathname.split('/').filter(Boolean);
  if (hostname === 'youtu.be') videoId = segments.length === 1 ? segments[0] : undefined;
  else if (url.pathname === '/watch') {
    const ids = url.searchParams.getAll('v');
    if (ids.length > 1) return null;
    videoId = ids[0] || undefined;
  }
  else if (['embed', 'shorts', 'live', 'v'].includes(segments[0]) && segments.length === 2) videoId = segments[1];
  if (!VIDEO_ID_PATTERN.test(videoId || '')) return null;
  return { provider: 'youtube' as const, videoId };
};

const parseVimeoUrl = (url: URL, hostname: string) => {
  let videoId;
  const segments = url.pathname.split('/').filter(Boolean);
  if (hostname === 'player.vimeo.com') {
    if (segments.length !== 2 || segments[0] !== 'video') return null;
    videoId = segments[1];
  } else {
    if (segments.length < 1 || segments.length > 2) return null;
    videoId = segments[0];
  }
  const parsedHash = readVimeoHash(url);
  if (!VIMEO_ID_PATTERN.test(videoId || '') || !parsedHash.valid) return null;
  const hash = parsedHash.hash;
  return { provider: 'vimeo' as const, videoId, ...(hash ? { hash } : {}) };
};

export const parseLinkMediaUrl = (value: unknown) => {
  if (typeof value !== 'string' || value.length < 1 || value.length > 4096) return null;
  let url;
  try { url = new URL(value); } catch { return null; }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port) return null;
  const hostname = url.hostname.toLowerCase();

  if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be', 'youtube-nocookie.com', 'www.youtube-nocookie.com'].includes(hostname)) {
    return parseYoutubeUrl(url, hostname);
  }

  if (['vimeo.com', 'www.vimeo.com', 'player.vimeo.com'].includes(hostname)) {
    return parseVimeoUrl(url, hostname);
  }

  return null;
};

/** A validated video descriptor. The size fields may be missing after a reset. */
export interface LinkMedia {
  provider: 'youtube' | 'vimeo';
  videoId: string;
  hash?: string;
  width?: number;
  height?: number;
  originalWidth?: number;
  originalHeight?: number;
}

const hasValidMediaDimensions = (media: Record<string, unknown>) => {
  const hasWidth = Object.hasOwn(media, 'width');
  const hasHeight = Object.hasOwn(media, 'height');
  if (hasWidth !== hasHeight) return false;
  const hasOriginalWidth = Object.hasOwn(media, 'originalWidth');
  const hasOriginalHeight = Object.hasOwn(media, 'originalHeight');
  if (hasOriginalWidth !== hasOriginalHeight) return false;
  if (!hasWidth && !hasOriginalWidth) return false;
  for (const field of ['width', 'height', 'originalWidth', 'originalHeight']) {
    if (Object.hasOwn(media, field)
        && (typeof media[field] !== 'number' || !Number.isFinite(media[field]) || media[field] <= 0 || media[field] > MAX_MEDIA_DIMENSION)) return false;
  }
  return true;
};

export const isValidLinkMedia = (media: unknown): media is LinkMedia => {
  if (!isObject(media)) return false;
  const keys = Object.keys(media);
  if (keys.some(key => !ALLOWED_MEDIA_KEYS.has(key))) return false;
  if ((media.provider !== 'youtube' && media.provider !== 'vimeo') || typeof media.videoId !== 'string') return false;
  if (media.provider === 'youtube' && !VIDEO_ID_PATTERN.test(media.videoId)) return false;
  if (media.provider === 'vimeo' && !VIMEO_ID_PATTERN.test(media.videoId)) return false;
  if (!hasValidMediaDimensions(media)) return false;
  if (media.provider === 'youtube' && Object.hasOwn(media, 'hash')) return false;
  if (media.hash !== undefined
      && (typeof media.hash !== 'string' || media.provider !== 'vimeo' || !VIMEO_HASH_PATTERN.test(media.hash))) return false;
  return true;
};

/** Return the current frame size, or the original size after native reset removes it. */
export const getLinkMediaDimensions = (media: unknown): { width: number; height: number } | null => {
  if (!isValidLinkMedia(media)) return null;
  if (media.width !== undefined && media.height !== undefined && Number.isFinite(media.width) && Number.isFinite(media.height)) {
    return { width: media.width, height: media.height };
  }
  if (media.originalWidth !== undefined && media.originalHeight !== undefined
      && Number.isFinite(media.originalWidth) && Number.isFinite(media.originalHeight)) {
    return { width: media.originalWidth, height: media.originalHeight };
  }
  return null;
};

/** Build an embed URL only from a validated provider descriptor. */
export const getLinkMediaEmbedUrl = (media: unknown): string | null => {
  if (!isValidLinkMedia(media)) return null;
  if (media.provider === 'youtube') return `https://www.youtube.com/embed/${media.videoId}`;
  const hash = media.hash ? `?h=${encodeURIComponent(media.hash)}` : '';
  return `https://player.vimeo.com/video/${media.videoId}${hash}`;
};
