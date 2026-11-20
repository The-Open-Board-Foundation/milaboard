// Stock photo search through the Pexels API. The server holds the API key.
// Browsers never contact Pexels. Photo files are fetched through this server.
const API_ORIGIN = 'https://api.pexels.com';
const IMAGE_HOST = 'images.pexels.com';
const PAGE_SIZE = 24;
const REQUEST_TIMEOUT_MS = 8000;
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_LIMIT = 200;
const RECOMMENDED_QUERY = 'creative inspiration';
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export class StockImageError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export interface StockPhoto {
  id: number;
  width: number;
  height: number;
  alt: string;
  photographer: string;
  photographerUrl: string;
  pageUrl: string;
  thumbnailUrl: string;
  fileUrl: string;
}

export interface StockImagePage {
  configured: boolean;
  photos: StockPhoto[];
  hasMore: boolean;
}

const cache = new Map<string, { expires: number; value: StockImagePage }>();

const isPexelsUrl = (value: unknown, host: string) => {
  if (typeof value !== 'string') return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' && (parsed.hostname === host || parsed.hostname.endsWith(`.${host}`));
  } catch {
    return false;
  }
};

const text = (value: unknown, limit: number) => typeof value === 'string' ? value.slice(0, limit) : '';

const mapPhoto = (raw: any): StockPhoto | null => {
  const thumbnailUrl = raw?.src?.medium;
  const fileUrl = raw?.src?.large2x || raw?.src?.large;
  if (!Number.isInteger(raw?.id) || !isPexelsUrl(thumbnailUrl, IMAGE_HOST) || !isPexelsUrl(fileUrl, IMAGE_HOST)) return null;
  const pageUrl = isPexelsUrl(raw?.url, 'pexels.com') ? raw.url : 'https://www.pexels.com';
  const photographerUrl = isPexelsUrl(raw?.photographer_url, 'pexels.com') ? raw.photographer_url : pageUrl;
  return {
    id: raw.id,
    width: Number(raw.width) || 0,
    height: Number(raw.height) || 0,
    alt: text(raw.alt, 200),
    photographer: text(raw.photographer, 100),
    photographerUrl,
    pageUrl,
    thumbnailUrl,
    fileUrl
  };
};

export type StockImageMode = 'recommended' | 'new' | 'search';

export async function listStockImages(apiKey: string, mode: StockImageMode, query: string, page: number): Promise<StockImagePage> {
  if (!apiKey) return { configured: false, photos: [], hasMore: false };
  const params = new URLSearchParams({ page: String(page), per_page: String(PAGE_SIZE) });
  let path = '/v1/curated';
  if (mode === 'search' || mode === 'recommended') {
    path = '/v1/search';
    params.set('query', mode === 'search' ? query : RECOMMENDED_QUERY);
  }
  const requestUrl = `${API_ORIGIN}${path}?${params}`;
  const cached = cache.get(requestUrl);
  if (cached && cached.expires > Date.now()) return cached.value;

  let response: Response;
  try {
    response = await fetch(requestUrl, {
      headers: { Authorization: apiKey },
      redirect: 'error',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
  } catch {
    throw new StockImageError('Stock photos could not be loaded.', 502);
  }
  if (response.status === 429) throw new StockImageError('The stock photo service is busy. Try again later.', 503);
  if (!response.ok) throw new StockImageError('Stock photos could not be loaded.', 502);
  let body: any;
  try {
    body = await response.json();
  } catch {
    throw new StockImageError('Stock photos could not be loaded.', 502);
  }
  const photos = (Array.isArray(body?.photos) ? body.photos : []).map(mapPhoto).filter(Boolean) as StockPhoto[];
  const value = { configured: true, photos, hasMore: typeof body?.next_page === 'string' };
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value as string);
  cache.set(requestUrl, { expires: Date.now() + CACHE_TTL_MS, value });
  return value;
}

/** Fetch one photo file. Only the Pexels image host is allowed. */
export async function fetchStockImageFile(source: string, maxBytes: number) {
  let parsed: URL;
  try {
    parsed = new URL(source);
  } catch {
    throw new StockImageError('The photo address is not valid.', 400);
  }
  if (parsed.protocol !== 'https:' || parsed.hostname !== IMAGE_HOST || !parsed.pathname.startsWith('/photos/')) {
    throw new StockImageError('The photo address is not valid.', 400);
  }
  let response: Response;
  try {
    response = await fetch(parsed.href, { redirect: 'error', signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS * 2) });
  } catch {
    throw new StockImageError('The photo could not be loaded.', 502);
  }
  if (!response.ok) throw new StockImageError('The photo could not be loaded.', 502);
  const type = (response.headers.get('content-type') || '').split(';')[0]!.trim().toLowerCase();
  if (!IMAGE_TYPES.has(type)) throw new StockImageError('The photo could not be loaded.', 502);
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) throw new StockImageError('The photo is too large.', 413);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > maxBytes) throw new StockImageError('The photo is too large.', 413);
  return { bytes, type };
}

const RATE_WINDOW_MS = 60 * 1000;
const RATE_LIMIT = 90;
const requestTimes = new Map<string, number[]>();

/** Allow a limited number of stock photo requests each minute for each account. */
export function reserveStockImageRequest(userId: string) {
  const now = Date.now();
  const recent = (requestTimes.get(userId) || []).filter(time => now - time < RATE_WINDOW_MS);
  if (recent.length >= RATE_LIMIT) {
    requestTimes.set(userId, recent);
    return false;
  }
  recent.push(now);
  requestTimes.set(userId, recent);
  return true;
}
