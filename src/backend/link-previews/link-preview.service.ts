import { fetchPublicDocument, LinkPreviewError, MAX_URL_LENGTH, parsePublicUrl, remainingTime, resolvePublicAddresses } from '../network/public-fetch';
import { parse as parseHtml } from 'parse5';
import { isValidLinkMedia, parseLinkMediaUrl } from '../../shared/domain/linkMedia';
import { isValidLinkImageSize } from '../../shared/domain/linkImage';

export { fetchPublicDocument, LinkPreviewError };

const MAX_PROVIDER_RESPONSE_BYTES = 64 * 1024;
const TOTAL_DEADLINE_MS = 10_000;
const DEFAULT_PREVIEW_LIMIT = 30;
const PREVIEW_WINDOW_MS = 60_000;
const MAX_GLOBAL_ACTIVE = 8;
const MAX_USER_ACTIVE = 2;
const previewAttempts = new Map<any, any>();
const activeByUser = new Map<any, any>();
let activeTotal = 0;

const fetchHtmlDocument = async (inputUrl: any, deadline: any) => fetchPublicDocument(inputUrl, deadline);

const cleanText = (value: any, maxLength: any) => Array.from(String(value || ''), character => {
  const codePoint: any = character.codePointAt(0);
  return codePoint < 32 || codePoint === 127 ? ' ' : character;
}).join('').replace(/\s+/g, ' ').trim().slice(0, maxLength);

const getAttr = (node: any, name: any) => node.attrs?.find((attribute: any) => attribute.name === name)?.value || '';

const IGNORED_DESCRIPTION_TAGS = new Set<any>(['script', 'style', 'noscript', 'template', 'nav', 'footer', 'header']);

const isHiddenNode = (node: any) => {
  if (node.attrs?.some((attribute: any) => attribute.name === 'hidden')) return true;
  if (getAttr(node, 'aria-hidden').trim().toLowerCase() === 'true') return true;
  const style = getAttr(node, 'style').toLowerCase();
  return /(?:^|;)\s*display\s*:\s*none(?:\s*!important)?\s*(?:;|$)/.test(style)
    || /(?:^|;)\s*visibility\s*:\s*(?:hidden|collapse)(?:\s*!important)?\s*(?:;|$)/.test(style);
};

const paragraphText = (paragraph: any) => {
  const stack = [{ node: paragraph, ignored: false, insideLink: false }];
  let text = '';
  let textOutsideLinks = '';
  let visited = 0;
  while (stack.length && visited < 10_000) {
    const entry: any = stack.pop()!;
    const node = entry.node;
    visited += 1;
    const tag = node.tagName || '';
    const ignored = entry.ignored || IGNORED_DESCRIPTION_TAGS.has(tag) || isHiddenNode(node);
    if (ignored) continue;
    if (node.nodeName === '#text') {
      const value = `${node.value || ''} `;
      text += value;
      if (!entry.insideLink) textOutsideLinks += value;
      continue;
    }
    const insideLink = entry.insideLink || tag === 'a';
    const children = node.childNodes || [];
    for (let index = children.length - 1; index >= 0; index -= 1) {
      stack.push({ node: children[index], ignored, insideLink });
    }
  }
  const clean = cleanText(text, 1000);
  const outside = cleanText(textOutsideLinks, 1000);
  return /[\p{L}\p{N}]/u.test(outside) ? clean : '';
};

const findBodyParagraphDescription = (document: any) => {
  const stack = [{ node: document, ignored: false }];
  let visited = 0;
  while (stack.length && visited < 30_000) {
    const { node, ignored: inheritedIgnored } = stack.pop()!;
    visited += 1;
    const tag = node.tagName || '';
    const ignored = inheritedIgnored || IGNORED_DESCRIPTION_TAGS.has(tag) || isHiddenNode(node);
    if (ignored) continue;
    if (tag === 'p') {
      const description = paragraphText(node);
      if (description) return description;
      continue;
    }
    const children = node.childNodes || [];
    for (let index = children.length - 1; index >= 0; index -= 1) {
      stack.push({ node: children[index], ignored });
    }
  }
  return '';
};

const parseMetadata = (html: any, finalUrl: any) => {
  const { document, meta, ogImages, icons, documentTitle, baseHref } = collectMetadata(html);
  let baseUrl = finalUrl;
  if (baseHref) {
    try { baseUrl = parsePublicUrl(new URL(baseHref, finalUrl).href); } catch { /* Use final URL if the base is invalid. */ }
  }
  const title = cleanText(meta.get('og:title') || meta.get('twitter:title') || documentTitle || finalUrl.hostname, 300);
  const metadataDescription = meta.get('og:description') || meta.get('twitter:description') || meta.get('description');
  const bodyDescription = metadataDescription ? '' : findBodyParagraphDescription(document);
  const description = cleanText(metadataDescription || bodyDescription, 1000);
  const siteName = cleanText(meta.get('og:site_name') || finalUrl.hostname.replace(/^www\./i, ''), 200);
  const { image, imageSize } = selectMetadataImage(meta, ogImages);
  const resolveAssetAgainstBase = (value: any) => {
    if (!value) return '';
    try { return new URL(value, baseUrl).href; } catch { return ''; }
  };
  return {
    title,
    description,
    siteName,
    image: resolveAssetAgainstBase(image),
    imageSize,
    icon: resolveAssetAgainstBase(icons[0])
  };
};

function selectMetadataImage(meta: Map<string, string>, ogImages: any[]) {
  const image = meta.get('og:image') || meta.get('og:image:url') || meta.get('twitter:image') || '';
  const selectedOgImage = ogImages.find(entry => entry.key === 'og:image')
    || ogImages.find(entry => entry.key === 'og:image:url');
  const imageSize = selectedOgImage && isValidLinkImageSize({ width: selectedOgImage.width, height: selectedOgImage.height })
    ? { width: selectedOgImage.width, height: selectedOgImage.height }
    : null;
  return { image, imageSize };
}

function collectMetadata(html: string) {
  const document = parseHtml(html, { scriptingEnabled: false });
  const meta = new Map<any, any>();
  const ogImages: any[] = [];
  let currentOgImage: any = null;
  const icons: any[] = [];
  let documentTitle = '';
  let baseHref = '';
  
  const stack: Array<any> = [document];
  let visited = 0;
  while (stack.length && visited < 30_000) {
    const node: any = stack.pop()!;
    visited += 1;
    if (node.tagName === 'meta') {
      currentOgImage = readMetadataTag(node, meta, ogImages, currentOgImage);
    } else if (node.tagName === 'link') {
      const rel = getAttr(node, 'rel').toLowerCase().split(/\s+/);
      const href = getAttr(node, 'href');
      if (href && rel.some((value: any) => ['icon', 'shortcut', 'apple-touch-icon'].includes(value))) icons.push(href);
    } else if (node.tagName === 'base' && !baseHref) {
      baseHref = getAttr(node, 'href');
    } else if (node.tagName === 'title' && !documentTitle) {
      documentTitle = (node.childNodes || []).map((child: any) => child.value || '').join(' ');
    }
    const children = node.childNodes || [];
    for (let index = children.length - 1; index >= 0; index -= 1) stack.push(children[index]);
  }

  return { document, meta, ogImages, icons, documentTitle, baseHref };
}

function readMetadataTag(node: any, meta: Map<string, string>, ogImages: any[], currentOgImage: any) {
  const key = (getAttr(node, 'property') || getAttr(node, 'name') || '').toLowerCase();
  const value = getAttr(node, 'content');
  if (key && value && !meta.has(key)) meta.set(key, value);
  if (value && (key === 'og:image' || key === 'og:image:url')) {
    const image = { key, url: value, width: null, height: null };
    ogImages.push(image);
    return image;
  } else if (value && currentOgImage && key === 'og:image:width') {
    currentOgImage.width = Number(value);
  } else if (value && currentOgImage && key === 'og:image:height') {
    currentOgImage.height = Number(value);
  }
  return currentOgImage;
}

// Metadata assets are returned as URLs only; they are never downloaded by this service.
const resolveMetadataAssets = async (metadata: any, finalUrl: any, deadline: any) => {
  const validateAsset = async (value: any) => {
    if (typeof value !== 'string' || value.length < 1 || value.length > MAX_URL_LENGTH) return '';
    try {
      const candidate = parsePublicUrl(new URL(value, finalUrl).href);
      await resolvePublicAddresses(candidate.hostname, deadline);
      return candidate.href;
    } catch { return ''; }
  };
  const image = await validateAsset(metadata.image);
  return {
    ...metadata,
    image,
    imageSize: image ? metadata.imageSize : null,
    icon: await validateAsset(metadata.icon)
  };
};

const PROVIDER_CONFIG: Record<string, any> = Object.freeze({
  youtube: Object.freeze({ host: 'www.youtube.com', siteName: 'YouTube' }),
  vimeo: Object.freeze({ host: 'vimeo.com', siteName: 'Vimeo' })
});

const fetchProviderMedia = async (url: any, providerMedia: any, deadline: any) => {
  const config = PROVIDER_CONFIG[providerMedia.provider];
  if (!config) return null;

  const endpoint = new URL(`https://${config.host}${providerMedia.provider === 'youtube' ? '/oembed' : '/api/oembed.json'}`);
  endpoint.searchParams.set('url', url.href);
  endpoint.searchParams.set('maxwidth', '480');
  endpoint.searchParams.set('maxheight', '270');

  const { html: body } = await fetchPublicDocument(endpoint.href, deadline, {
    accept: 'application/json',
    contentTypes: ['application/json'],
    maxBytes: MAX_PROVIDER_RESPONSE_BYTES,
    allowedHosts: new Set<any>([config.host])
  });
  let response;
  try { response = JSON.parse(body); }
  catch { return null; }
  if (!response || response.type !== 'video') return null;
  const providerWidth = Number(response.width);
  const providerHeight = Number(response.height);
  if (!Number.isFinite(providerWidth) || !Number.isFinite(providerHeight)
      || providerWidth <= 0 || providerHeight <= 0
      || providerWidth > 16_384 || providerHeight > 16_384) return null;
  // The observed native YouTube fixture uses a 16:9 player frame. Keep that
  // local frame policy separate from the dimensions suggested by oEmbed.
  const [width, height] = providerMedia.provider === 'youtube'
    ? [480, 270]
    : [providerWidth, providerHeight];
  const media = { ...providerMedia, width, height, originalWidth: width, originalHeight: height };
  if (!isValidLinkMedia(media)) return null;

  const previewImage = typeof response.thumbnail_url === 'string' ? response.thumbnail_url : '';
  const safeAssets = await resolveMetadataAssets({ image: previewImage, icon: '' }, endpoint, deadline);
  return {
    title: cleanText(response.title, 300) || url.hostname,
    description: '',
    siteName: config.siteName,
    image: safeAssets.image,
    icon: '',
    mediaType: 'RICH',
    media,
    showCaption: false
  };
};

export const reserveLinkPreviewRequest = (userId: any) => {
  const now = Date.now();
  for (const [key, entry] of previewAttempts) {
    if (entry.timestamps.every((timestamp: any) => now - timestamp >= PREVIEW_WINDOW_MS)) previewAttempts.delete(key);
  }
  if (previewAttempts.size > 10_000 && !previewAttempts.has(userId)) previewAttempts.delete(previewAttempts.keys().next().value);
  const entry = previewAttempts.get(userId) || { timestamps: [] };
  entry.timestamps = entry.timestamps.filter((timestamp: any) => now - timestamp < PREVIEW_WINDOW_MS);
  if (entry.timestamps.length >= DEFAULT_PREVIEW_LIMIT) return false;
  if (activeTotal >= MAX_GLOBAL_ACTIVE || (activeByUser.get(userId) || 0) >= MAX_USER_ACTIVE) return false;
  entry.timestamps.push(now);
  previewAttempts.set(userId, entry);
  activeByUser.set(userId, (activeByUser.get(userId) || 0) + 1);
  activeTotal += 1;
  return true;
};

export const releaseLinkPreviewRequest = (userId: any) => {
  const active = activeByUser.get(userId) || 0;
  if (active <= 1) activeByUser.delete(userId);
  else activeByUser.set(userId, active - 1);
  activeTotal = Math.max(0, activeTotal - 1);
};

export const fetchLinkPreview = async (inputUrl: any) => {
  const initialUrl = parsePublicUrl(inputUrl);
  const deadline = Date.now() + TOTAL_DEADLINE_MS;
  const providerMedia = parseLinkMediaUrl(initialUrl.href);
  if (providerMedia) {
    try {
      const providerPreview = await fetchProviderMedia(initialUrl, providerMedia, deadline);
      if (providerPreview) {
        remainingTime(deadline);
        return { url: initialUrl.href, ...providerPreview };
      }
    } catch {
      // Provider lookup is best-effort. Fall back to the same bounded generic preview.
    }
  }

  const { html, finalUrl } = await fetchHtmlDocument(initialUrl.href, deadline);
  const metadata = parseMetadata(html, finalUrl);
  const safeMetadata = await resolveMetadataAssets(metadata, finalUrl, deadline);
  remainingTime(deadline);
  return {
    url: initialUrl.href,
    title: safeMetadata.title || initialUrl.hostname,
    description: safeMetadata.description,
    image: safeMetadata.image,
    imageSize: safeMetadata.imageSize,
    icon: safeMetadata.icon,
    siteName: safeMetadata.siteName || initialUrl.hostname,
    mediaType: safeMetadata.image ? 'IMAGE' : 'NO_MEDIA',
    media: null as any
  };
};
