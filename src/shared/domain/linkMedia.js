const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;
const VIMEO_ID_PATTERN = /^[0-9]{1,20}$/;
const VIMEO_HASH_PATTERN = /^[A-Za-z0-9]{1,64}$/;
const MAX_MEDIA_DIMENSION = 16_384;
const ALLOWED_MEDIA_KEYS = new Set(['provider', 'videoId', 'width', 'height', 'hash']);

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

const readVimeoHash = url => {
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
export const parseLinkMediaUrl = value => {
  if (typeof value !== 'string' || value.length < 1 || value.length > 4096) return null;
  let url;
  try { url = new URL(value); } catch { return null; }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port) return null;
  const hostname = url.hostname.toLowerCase();
  let provider;
  let videoId;
  let hash;

  if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be', 'youtube-nocookie.com', 'www.youtube-nocookie.com'].includes(hostname)) {
    provider = 'youtube';
    const segments = url.pathname.split('/').filter(Boolean);
    if (hostname === 'youtu.be') videoId = segments.length === 1 ? segments[0] : undefined;
    else if (url.pathname === '/watch') {
      const ids = url.searchParams.getAll('v');
      if (ids.length > 1) return null;
      videoId = ids[0] || undefined;
    }
    else if (['embed', 'shorts', 'live', 'v'].includes(segments[0]) && segments.length === 2) videoId = segments[1];
    if (!VIDEO_ID_PATTERN.test(videoId || '')) return null;
    return { provider, videoId };
  }

  if (['vimeo.com', 'www.vimeo.com', 'player.vimeo.com'].includes(hostname)) {
    provider = 'vimeo';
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
    hash = parsedHash.hash;
    return { provider, videoId, ...(hash ? { hash } : {}) };
  }

  return null;
};

export const isValidLinkMedia = media => {
  if (!isObject(media)) return false;
  const keys = Object.keys(media);
  if (keys.some(key => !ALLOWED_MEDIA_KEYS.has(key))) return false;
  if (!['youtube', 'vimeo'].includes(media.provider) || typeof media.videoId !== 'string') return false;
  if (media.provider === 'youtube' && !VIDEO_ID_PATTERN.test(media.videoId)) return false;
  if (media.provider === 'vimeo' && !VIMEO_ID_PATTERN.test(media.videoId)) return false;
  if (!Number.isFinite(media.width) || media.width <= 0 || media.width > MAX_MEDIA_DIMENSION) return false;
  if (!Number.isFinite(media.height) || media.height <= 0 || media.height > MAX_MEDIA_DIMENSION) return false;
  if (media.provider === 'youtube' && Object.hasOwn(media, 'hash')) return false;
  if (media.hash !== undefined
      && (typeof media.hash !== 'string' || media.provider !== 'vimeo' || !VIMEO_HASH_PATTERN.test(media.hash))) return false;
  return true;
};

/** Build an embed URL only from a validated provider descriptor. */
export const getLinkMediaEmbedUrl = media => {
  if (!isValidLinkMedia(media)) return null;
  if (media.provider === 'youtube') return `https://www.youtube.com/embed/${media.videoId}`;
  const hash = media.hash ? `?h=${encodeURIComponent(media.hash)}` : '';
  return `https://player.vimeo.com/video/${media.videoId}${hash}`;
};
