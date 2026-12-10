import { fetchPublicDocument } from '../link-previews/link-preview.service';

// Multi-provider stock photo search (Unsplash, Pixabay, Pexels, Openverse).
// The server holds any API key. Browsers never contact the provider directly;
// photo files are fetched through this server with strict host/URL allowlists.

const PAGE_SIZE = 24;
const REQUEST_TIMEOUT_MS = 8000;
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_LIMIT = 200;
const ALLOWED_URL_LIMIT = 4000;
const RECOMMENDED_QUERY = 'creative inspiration';
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export type StockImageProviderId = 'unsplash' | 'pixabay' | 'pexels' | 'openverse';
export type StockImageMode = 'recommended' | 'new' | 'search';

export interface StockImageProviderMeta {
  id: StockImageProviderId;
  name: string;
  url: string;
}

export const STOCK_IMAGE_PROVIDERS: Record<StockImageProviderId, StockImageProviderMeta> = {
  unsplash: { id: 'unsplash', name: 'Unsplash', url: 'https://unsplash.com' },
  pixabay: { id: 'pixabay', name: 'Pixabay', url: 'https://pixabay.com' },
  pexels: { id: 'pexels', name: 'Pexels', url: 'https://www.pexels.com' },
  openverse: { id: 'openverse', name: 'Openverse', url: 'https://openverse.org' }
};

export function parseStockImageProvider(value: unknown): StockImageProviderId | '' {
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (normalized === 'unsplash' || normalized === 'pixabay' || normalized === 'pexels' || normalized === 'openverse') {
    return normalized;
  }
  return '';
}

export class StockImageError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export interface StockPhoto {
  id: string;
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
  provider?: StockImageProviderMeta;
  photos: StockPhoto[];
  hasMore: boolean;
}

const cache = new Map<string, { expires: number; value: StockImagePage }>();
const allowedOpenverseUrls = new Map<string, number>();

const rememberOpenverseUrl = (value: string) => {
  if (allowedOpenverseUrls.size >= ALLOWED_URL_LIMIT) {
    allowedOpenverseUrls.delete(allowedOpenverseUrls.keys().next().value as string);
  }
  allowedOpenverseUrls.set(value, Date.now() + CACHE_TTL_MS * 3);
};

const isAllowedOpenverseUrl = (value: string) => {
  const expires = allowedOpenverseUrls.get(value);
  if (!expires) return false;
  if (expires <= Date.now()) {
    allowedOpenverseUrls.delete(value);
    return false;
  }
  return true;
};

const isHttpsHost = (value: unknown, hosts: readonly string[]) => {
  if (typeof value !== 'string') return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' && hosts.some(host => parsed.hostname === host || parsed.hostname.endsWith(`.${host}`));
  } catch {
    return false;
  }
};

const isPublicHttpsUrl = (value: unknown) => {
  if (typeof value !== 'string') return false;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.endsWith('.local') || host.endsWith('.internal')) return false;
    return true;
  } catch {
    return false;
  }
};

const text = (value: unknown, limit: number) => typeof value === 'string' ? value.slice(0, limit) : '';

const mapPexelsPhoto = (raw: any): StockPhoto | null => {
  const thumbnailUrl = raw?.src?.medium;
  const fileUrl = raw?.src?.large2x || raw?.src?.large;
  if (!Number.isInteger(raw?.id) || !isHttpsHost(thumbnailUrl, ['images.pexels.com']) || !isHttpsHost(fileUrl, ['images.pexels.com'])) return null;
  const pageUrl = isHttpsHost(raw?.url, ['pexels.com']) ? raw.url : 'https://www.pexels.com';
  const photographerUrl = isHttpsHost(raw?.photographer_url, ['pexels.com']) ? raw.photographer_url : pageUrl;
  return {
    id: String(raw.id),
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

const mapUnsplashPhoto = (raw: any): StockPhoto | null => {
  const id = typeof raw?.id === 'string' && raw.id ? raw.id : '';
  const thumbnailUrl = raw?.urls?.small || raw?.urls?.thumb;
  const fileUrl = raw?.urls?.regular || raw?.urls?.full;
  if (!id || !isHttpsHost(thumbnailUrl, ['images.unsplash.com']) || !isHttpsHost(fileUrl, ['images.unsplash.com'])) return null;
  const pageUrl = isHttpsHost(raw?.links?.html, ['unsplash.com']) ? raw.links.html : 'https://unsplash.com';
  const photographerUrl = isHttpsHost(raw?.user?.links?.html, ['unsplash.com']) ? raw.user.links.html : pageUrl;
  return {
    id,
    width: Number(raw.width) || 0,
    height: Number(raw.height) || 0,
    alt: text(raw.alt_description || raw.description, 200),
    photographer: text(raw?.user?.name, 100),
    photographerUrl,
    pageUrl,
    thumbnailUrl,
    fileUrl
  };
};

const mapPixabayPhoto = (raw: any): StockPhoto | null => {
  if (!Number.isInteger(raw?.id)) return null;
  const thumbnailUrl = raw?.webformatURL || raw?.previewURL;
  const fileUrl = raw?.largeImageURL || raw?.webformatURL;
  const hosts = ['pixabay.com', 'cdn.pixabay.com'];
  if (!isHttpsHost(thumbnailUrl, hosts) || !isHttpsHost(fileUrl, hosts)) return null;
  const pageUrl = isHttpsHost(raw?.pageURL, ['pixabay.com']) ? raw.pageURL : 'https://pixabay.com';
  return {
    id: String(raw.id),
    width: Number(raw.imageWidth || raw.webformatWidth) || 0,
    height: Number(raw.imageHeight || raw.webformatHeight) || 0,
    alt: text(raw.tags, 200),
    photographer: text(raw.user, 100),
    photographerUrl: pageUrl,
    pageUrl,
    thumbnailUrl,
    fileUrl
  };
};

const mapOpenversePhoto = (raw: any): StockPhoto | null => {
  const id = typeof raw?.id === 'string' && raw.id ? raw.id : '';
  const thumbnailUrl = raw?.thumbnail;
  const fileUrl = raw?.url;
  if (!id || !isPublicHttpsUrl(thumbnailUrl) || !isPublicHttpsUrl(fileUrl)) return null;
  rememberOpenverseUrl(thumbnailUrl);
  rememberOpenverseUrl(fileUrl);
  const pageUrl = isPublicHttpsUrl(raw?.foreign_landing_url) ? raw.foreign_landing_url : 'https://openverse.org';
  const photographerUrl = isPublicHttpsUrl(raw?.creator_url) ? raw.creator_url : pageUrl;
  return {
    id,
    width: Number(raw.width) || 0,
    height: Number(raw.height) || 0,
    alt: text(raw.title, 200),
    photographer: text(raw.creator, 100),
    photographerUrl,
    pageUrl,
    thumbnailUrl,
    fileUrl
  };
};

async function fetchJson(url: string, headers: Record<string, string>) {
  let response: Response;
  try {
    response = await fetch(url, {
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
  } catch {
    throw new StockImageError('Stock photos could not be loaded.', 502);
  }
  if (response.status === 429) throw new StockImageError('The stock photo service is busy. Try again later.', 503);
  if (!response.ok) throw new StockImageError('Stock photos could not be loaded.', 502);
  try {
    return await response.json();
  } catch {
    throw new StockImageError('Stock photos could not be loaded.', 502);
  }
}

export async function listStockImages(
  provider: StockImageProviderId | '',
  apiKey: string,
  mode: StockImageMode,
  query: string,
  page: number
): Promise<StockImagePage> {
  if (!provider) return { configured: false, photos: [], hasMore: false };
  if (provider !== 'openverse' && !apiKey) return { configured: false, photos: [], hasMore: false };

  const providerMeta = STOCK_IMAGE_PROVIDERS[provider];
  const effectiveQuery = mode === 'search' ? query : RECOMMENDED_QUERY;
  const cacheKey = `${provider}:${mode}:${effectiveQuery}:${page}`;
  const cached = cache.get(cacheKey);
  if (cached && cached.expires > Date.now()) return cached.value;

  const { photos, hasMore } = await listProviderPhotos(provider, apiKey, mode, effectiveQuery, page);

  const value: StockImagePage = { configured: true, provider: providerMeta, photos, hasMore };
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value as string);
  cache.set(cacheKey, { expires: Date.now() + CACHE_TTL_MS, value });
  return value;
}

async function listProviderPhotos(provider: StockImageProviderId, apiKey: string, mode: StockImageMode, query: string, page: number) {
  switch (provider) {
    case 'pexels': return listPexelsPhotos(apiKey, mode, query, page);
    case 'unsplash': return listUnsplashPhotos(apiKey, mode, query, page);
    case 'pixabay': return listPixabayPhotos(apiKey, mode, query, page);
    case 'openverse': return listOpenversePhotos(apiKey, mode, query, page);
    default: return { photos: [], hasMore: false };
  }
}

async function listPexelsPhotos(apiKey: string, mode: StockImageMode, effectiveQuery: string, page: number) {
  const params = new URLSearchParams({ page: String(page), per_page: String(PAGE_SIZE) });
  let path = '/v1/curated';
  if (mode === 'search' || mode === 'recommended') {
    path = '/v1/search';
    params.set('query', effectiveQuery);
  }
  const body = await fetchJson(`https://api.pexels.com${path}?${params}`, { Authorization: apiKey });
  const photos = (Array.isArray(body?.photos) ? body.photos : []).map(mapPexelsPhoto).filter(Boolean) as StockPhoto[];
  const hasMore = typeof body?.next_page === 'string';
  return { photos, hasMore };
}

async function listUnsplashPhotos(apiKey: string, mode: StockImageMode, effectiveQuery: string, page: number) {
  const headers = { Authorization: `Client-ID ${apiKey}`, 'Accept-Version': 'v1' };
  if (mode === 'new') {
    const params = new URLSearchParams({ page: String(page), per_page: String(PAGE_SIZE), order_by: 'latest' });
    const body = await fetchJson(`https://api.unsplash.com/photos?${params}`, headers);
    const photos = (Array.isArray(body) ? body : []).map(mapUnsplashPhoto).filter(Boolean) as StockPhoto[];
    return { photos, hasMore: photos.length >= PAGE_SIZE };
  }

  const params = new URLSearchParams({ page: String(page), per_page: String(PAGE_SIZE), query: effectiveQuery });
  const body = await fetchJson(`https://api.unsplash.com/search/photos?${params}`, headers);
  const photos = (Array.isArray(body?.results) ? body.results : []).map(mapUnsplashPhoto).filter(Boolean) as StockPhoto[];
  return { photos, hasMore: page < Number(body?.total_pages || 0) };
}

async function listPixabayPhotos(apiKey: string, mode: StockImageMode, effectiveQuery: string, page: number) {
  const params = new URLSearchParams({
    key: apiKey,
    q: mode === 'new' ? '' : effectiveQuery,
    image_type: 'photo',
    safesearch: 'true',
    order: mode === 'new' ? 'latest' : 'popular',
    page: String(page),
    per_page: String(PAGE_SIZE)
  });
  const body = await fetchJson(`https://pixabay.com/api/?${params}`, {});
  const photos = (Array.isArray(body?.hits) ? body.hits : []).map(mapPixabayPhoto).filter(Boolean) as StockPhoto[];
  const hasMore = page * PAGE_SIZE < Number(body?.totalHits || 0);
  return { photos, hasMore };
}

async function listOpenversePhotos(apiKey: string, mode: StockImageMode, effectiveQuery: string, page: number) {
  const params = new URLSearchParams({
    q: mode === 'new' ? 'photography' : effectiveQuery,
    page: String(page),
    page_size: String(Math.min(20, PAGE_SIZE)),
    mature: 'false'
  });
  const headers: Record<string, string> = { 'User-Agent': 'Milaboard/1.0' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  const body = await fetchJson(`https://api.openverse.org/v1/images/?${params}`, headers);
  const photos = (Array.isArray(body?.results) ? body.results : []).map(mapOpenversePhoto).filter(Boolean) as StockPhoto[];
  const hasMore = page < Number(body?.page_count || 0);
  return { photos, hasMore };
}

/** Fetch one photo file. Strictly restricted to the active provider's allowlisted hosts/URLs. */
export async function fetchStockImageFile(
  provider: StockImageProviderId | '',
  source: string,
  maxBytes: number
) {
  if (!provider) throw new StockImageError('Stock photos are not configured.', 400);
  let parsed: URL;
  try {
    parsed = new URL(source);
  } catch {
    throw new StockImageError('The photo address is not valid.', 400);
  }
  if (parsed.protocol !== 'https:') throw new StockImageError('The photo address is not valid.', 400);

  let allowed = false;
  if (provider === 'pexels') {
    allowed = parsed.hostname === 'images.pexels.com' && parsed.pathname.startsWith('/photos/');
  } else if (provider === 'unsplash') {
    allowed = parsed.hostname === 'images.unsplash.com';
  } else if (provider === 'pixabay') {
    allowed = parsed.hostname === 'pixabay.com' || parsed.hostname === 'cdn.pixabay.com';
  } else if (provider === 'openverse') {
    allowed = isAllowedOpenverseUrl(parsed.href) || parsed.hostname === 'api.openverse.org';
  }
  if (!allowed) throw new StockImageError('The photo address is not valid.', 400);

  let result: { html: Buffer; contentType: string };
  try {
    result = await fetchPublicDocument(parsed.href, Date.now() + REQUEST_TIMEOUT_MS * 2, {
      accept: 'image/jpeg,image/png,image/webp',
      contentTypes: [...IMAGE_TYPES],
      maxBytes,
      binary: true,
      allowedHosts: provider === 'openverse' ? undefined : new Set([parsed.hostname])
    });
  } catch (error: any) {
    if (error?.status === 413) throw new StockImageError('The photo is too large.', 413);
    throw new StockImageError('The photo could not be loaded.', 502);
  }
  const bytes = new Uint8Array(result.html);
  const type = result.contentType;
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
