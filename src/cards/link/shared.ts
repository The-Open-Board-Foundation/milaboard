import { clean, paragraph, noteBlocks } from '../../shared/domain/linearExport';
import { noteToPlainText, noteToMarkdown, markdownLink, escapeMarkdownText } from '../../shared/domain/noteTextExport';
import { boundedLabel } from '../../shared/domain/searchFields';
import { isValidGitCardData } from '../../shared/domain/gitCard';
import { isPlainTextNoteWithinLimits, validateNoteContent, isSafeNoteLink } from '../../shared/domain/noteContent';
import { isValidMapLocation, getLinkCaptionText, getLinkCaptionContent, hasLinkCaption } from '../../shared/domain/linkContent';
import { isValidLinkMedia } from '../../shared/domain/linkMedia';
import { isValidLinkImageSize } from '../../shared/domain/linkImage';
import { validOptionalString, validOptionalBoolean, isPositiveDimension, validDimension, validAccentColor } from '../../shared/domain/cardValidation';
import { LINK_DEFAULT_MIN_HEIGHT_GU, getSafeItemDimension, positiveDimension } from '../../shared/domain/cardDimensions';
import type { ItemRecord, SharedCardDefinition, LinearData } from '../../shared/cards/types';

const isMediaLinkType = (value: unknown) => value === 'audio' || value === 'video';

const validateLinkProvider = (id: unknown, data: ItemRecord): string | null => {
  if (data.media !== undefined && data.media !== null && !isValidLinkMedia(data.media)) return `Link ${id} has invalid provider media.`;
  if (data.mediaType === 'RICH' && !isValidLinkMedia(data.media)) return `Link ${id} is missing valid provider media.`;
  if (data.media !== undefined && data.media !== null && data.mediaType !== 'RICH') return `Link ${id} has provider media without RICH media type.`;
  return null;
};

const validMediaOnlyDisplay = (value: unknown) =>
  value === undefined || value === 'showAll' || value === 'mediaOnly-tooSmall' || value === 'mediaOnly-preference';

const validateLinkMediaData = (item: ItemRecord, data: ItemRecord): string | null => {
  const id = item.id || '';
  if (data.imageSize !== undefined && data.imageSize !== null && !isValidLinkImageSize(data.imageSize)) return `Link ${id} has invalid image dimensions.`;
  if (data.imageFrameSize !== undefined && data.imageFrameSize !== null
    && (data.mediaType === 'RICH' || !isValidLinkImageSize(data.imageFrameSize))) {
    return `Link ${id} has invalid image frame dimensions.`;
  }
  if (data.linkType !== undefined && !isMediaLinkType(data.linkType)) return `Link ${id} has an invalid link type.`;
  if (data.mediaType !== undefined && !(typeof data.mediaType === 'string' && ['RICH', 'NO_MEDIA', 'IMAGE'].includes(data.mediaType))) return `Link ${id} has an invalid media type.`;
  if (!validMediaOnlyDisplay(data.mediaOnlyDisplay)) {
    return `Link ${id} has an invalid media display setting.`;
  }
  return validateLinkProvider(id, data);
};

const validateLinkAddress = (id: unknown, data: ItemRecord): string | null => {
  if (!(data.url === undefined || data.url === '' || isSafeNoteLink(data.url) || (isMediaLinkType(data.linkType) && data.url === null))) {
    return `Link ${id} has invalid url.`;
  }
  if (isMediaLinkType(data.linkType)
    && (!isPositiveDimension(data.widthGU) || !isPositiveDimension(data.minHeight))) {
    return `Media link ${id} has invalid dimensions.`;
  }
  for (const field of ['title', 'description', 'image', 'icon', 'siteName']) {
    if (!validOptionalString(data, field)) return `Link ${id} has invalid ${field}.`;
  }
  return null;
};

const validateLinkDisplay = (item: ItemRecord, data: ItemRecord): string | null => {
  const id = item.id || '';
  if (!validDimension(data, 'widthGU')) return `Link ${id} has invalid widthGU.`;
  if (!validDimension(data, 'minHeight')) return `Link ${id} has invalid minHeight.`;
  if (data.caption !== undefined
    && !(typeof data.caption === 'string'
      ? isPlainTextNoteWithinLimits(data.caption)
      : !validateNoteContent(data.caption))) return `Link ${id} has invalid caption.`;
  if (!validOptionalBoolean(data, 'showCaption')) return `Link ${id} has invalid caption visibility.`;
  if (data.mapLocation !== undefined && !isValidMapLocation(data.mapLocation)) return `Link ${id} has an invalid map location.`;
  if (!validOptionalBoolean(data, 'showMedia')) return `Link ${id} has invalid media visibility.`;
  return validateLinkAddress(id, data);
};

const validateLinkData = (item: ItemRecord, data: ItemRecord): string | null => {
  if (data.git !== undefined && data.git !== null && !isValidGitCardData(data.git)) return `Link ${item.id || ''} has invalid Git details.`;
  if (!validAccentColor(data.color)) return `Link ${item.id || ''} has an invalid accent color.`;
  return validateLinkMediaData(item, data) ?? validateLinkDisplay(item, data);
};

function linkBody(data: LinearData, format: string) {
  const title = clean(data.title) || clean(data.label) || clean(data.url);
  const description = clean(data.description);
  const captionContent = data.showCaption === false ? null : getLinkCaptionContent(data);
  const hasCaption = hasLinkCaption(data);
  if (format === 'markdown') {
    const linked = data.url ? markdownLink(title || data.url, data.url) : escapeMarkdownText(title);
    const caption = hasCaption
      ? (captionContent ? noteToMarkdown({ content: captionContent }) : '')
      : (data.showCaption === false ? '' : (description ? escapeMarkdownText(description) : ''));
    return [linked, caption].filter(Boolean).join('\n\n');
  }
  const caption = hasCaption
    ? (captionContent ? noteToPlainText({ content: captionContent }) : '')
    : (data.showCaption === false ? '' : description);
  return [title, caption].filter(Boolean).join('\n');
}

function appendWordLinkCaption(data: LinearData, blocks: unknown[]) {
  if (data?.showCaption === false) return;
  if (hasLinkCaption(data)) {
    const caption = getLinkCaptionContent(data);
    if (caption) blocks.push(...noteBlocks({ content: caption }));
  } else if (data?.description?.trim()) blocks.push(paragraph(data.description.trim()));
}

function appendWordLink(data: LinearData, blocks: unknown[]) {
  const title = data?.title?.trim() || data?.label?.trim() || data?.url?.trim() || '';
  const url = data?.url;
  blocks.push(paragraph(title, url && isSafeNoteLink(url) ? [{ type: 'link', attrs: { href: url } }] : undefined));
  appendWordLinkCaption(data, blocks);
}

const card = {
  searchLabel: data => boundedLabel(data.title) || boundedLabel(data.siteName) || boundedLabel(getLinkCaptionText(data)) || boundedLabel(data.url) || 'Untitled link',
  searchParts: data => [data.label, data.title, data.text, getLinkCaptionText(data)],
  toLinearExport: (data, { format }) => linkBody(data, format),
  toWordBlocks: data => {
    const blocks: unknown[] = [];
    appendWordLink(data, blocks);
    return blocks;
  },
  type: 'link',
  surface: 'elevated',
  dragShadow: true,
  order: 20,
  domainOrder: 90,
  capabilities: { readOnlyMenu: true, attachedComments: true, reactions: true, unsorted: true },
  labelErrorName: 'Link',
  validateData: validateLinkData,
  validationPhase: 'beforeComments',
  geometry: {
    column: ({ data, rowWidth }) => !data.url && !data.mapLocation ? { width: rowWidth, height: 70 } : null,
    defaults: Object.freeze({ width: 338, widthGU: 34, height: 68, minHeight: 58 }),
    measure: (data, _fallback, interfaceScale) => {
      if (!positiveDimension(data.widthGU)) return null;
      const scale = getSafeItemDimension(interfaceScale, 1);
      const width = Math.max(2.01, (data.widthGU * 10 * scale - 2) / scale);
      const minimumHeight = getSafeItemDimension(data.minHeight, LINK_DEFAULT_MIN_HEIGHT_GU * 10);
      const height = Math.max(minimumHeight, getSafeItemDimension(data.height, 68));
      return { width, height };
    }
  },
  toolbar: [
    { id: 'link', section: 'cards', order: 20, iconShape: 'medium' },
    { id: 'audio', section: 'more', order: 120 },
    { id: 'video', section: 'more', order: 130 },
    { id: 'map', section: 'more', order: 140, moreBefore: 'video' }
  ]
} as const satisfies SharedCardDefinition;

declare module '../../shared/cards/types' {
  interface CardModules { link: typeof card }
}

export default card;
