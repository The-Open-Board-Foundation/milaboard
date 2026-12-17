import { clean, paragraph, wordCaption, explicitCaption } from '../../shared/domain/linearExport';
import { escapeMarkdownText } from '../../shared/domain/noteTextExport';
import { attachmentOf } from '../../shared/domain/itemTextFields';
import { boundedLabel } from '../../shared/domain/searchFields';
import { validateNoteContent, getNoteText } from '../../shared/domain/noteContent';
import { isValidImageAspectRatio, getFileImageFrameRatio } from '../../shared/domain/fileImageFrame';
import { isRasterImageMime } from '../../shared/domain/rasterImageMime';
import { MAX_FILE_CARD_TITLE_LENGTH, ATTACHMENT_ID_PATTERN, validOptionalBoolean, validDimension } from '../../shared/domain/cardValidation';
import { FILE_ICON_DIMENSIONS, FILE_ROW_DIMENSIONS, getSafeItemDimension } from '../../shared/domain/cardDimensions';
import type { GeometryData, GeometryAttachments, ItemRecord, SharedCardDefinition } from '../../shared/cards/types';

const defaults = Object.freeze({ width: 288, height: 96 });

const isOrdinaryFile = (data: GeometryData, attachments?: GeometryAttachments) => {
  if (typeof data.attachmentId !== 'string') return false;
  const mimeType = attachments?.[data.attachmentId]?.mimeType ?? data.mimeType;
  // Preserve saved dimensions until the attachment type is known.
  return typeof mimeType === 'string' && mimeType.length > 0 && !isRasterImageMime(mimeType);
};

const validateFileAspectRatio = (id: unknown, data: ItemRecord): string | null => {
  if (!validDimension(data, 'imageAspectRatio')
    || (data.imageAspectRatio !== undefined
      && (typeof data.imageAspectRatio !== 'number' || (data.width !== undefined && data.width !== null && typeof data.width !== 'number')
        || !Number.isFinite((data.width ?? defaults.width) / data.imageAspectRatio)
        || (data.width ?? defaults.width) / data.imageAspectRatio <= 0))) {
    return `File ${id} has an invalid image aspect ratio.`;
  }
  return null;
};

const validateFileData = (item: ItemRecord, data: ItemRecord): string | null => {
  const id = item.id || '';
  if (data.attachmentId !== null
    && (typeof data.attachmentId !== 'string' || !ATTACHMENT_ID_PATTERN.test(data.attachmentId))) {
    return `File ${id} must have a valid attachment id or be an empty placeholder.`;
  }
  if (data.title !== undefined && (typeof data.title !== 'string' || data.title.length > MAX_FILE_CARD_TITLE_LENGTH)) {
    return `File ${id} has an invalid title.`;
  }
  if (data.imageFrameAspectRatio !== undefined && (!isValidImageAspectRatio(data.imageAspectRatio)
      || !isValidImageAspectRatio(data.imageFrameAspectRatio)
      || !isValidImageAspectRatio(Number(data.width ?? defaults.width) / data.imageFrameAspectRatio))) {
    return `File ${id} has an invalid image frame.`;
  }
  const aspectError = validateFileAspectRatio(id, data);
  if (aspectError) return aspectError;
  if (data.caption !== undefined && validateNoteContent(data.caption)) return `File ${id} has an invalid caption.`;
  if (!validOptionalBoolean(data, 'showCaption')) return `File ${id} has invalid caption visibility.`;
  for (const field of ['name', 'filename', 'size', 'mimeType', 'mediaType', 'bytes', 'blob', 'dataUrl', 'base64']) {
    if (Object.hasOwn(data, field)) return `File ${id} cannot store attachment metadata or bytes in board data.`;
  }
  return null;
};

const card = {
  searchLabel: (data, _display, attachments) => boundedLabel(data.title) || boundedLabel(attachments instanceof Map ? attachments.get(data.attachmentId as string)?.name : typeof data.attachmentId === 'string' ? attachments?.[data.attachmentId]?.name : undefined) || 'Untitled file',
  searchParts: (data, attachments) => [data.label, data.title, attachmentOf(attachments, data.attachmentId)?.name, data.text, getNoteText({ content: data.caption })],
  toLinearExport: (data, { format }) => {
    const title = clean(data.title) || clean(data.label) || 'File';
    const label = format === 'markdown' ? `File: ${escapeMarkdownText(title)}` : `File: ${title}`;
    return [label, explicitCaption(data, format)].filter(Boolean).join('\n\n');
  },
  toWordBlocks: data => {
    const title = data.title?.trim() || data.label?.trim() || 'File';
    return [paragraph(`File: ${title}`), ...wordCaption(data)];
  },
  type: 'file',
  surface: (data, attachments) => typeof data.attachmentId === 'string' && isRasterImageMime(attachments?.[data.attachmentId]?.mimeType ?? data.mimeType)
    ? 'elevated' : 'icon',
  dragShadow: true,
  unsortedFrame: 'panelWithCardSelection',
  order: 60,
  domainOrder: 80,
  capabilities: { readOnlyOpen: true, readOnlyMenu: true, attachedComments: true, reactions: true, unsorted: true },
  validateData: validateFileData,
  geometry: {
    column: ({ data, attachments, rowWidth }) => isOrdinaryFile(data, attachments) ? { width: rowWidth, height: FILE_ROW_DIMENSIONS.height } : null,
    emptyColumnSlotHeight: ({ data, attachments, rowWidth }) => {
      const ratio = getFileImageFrameRatio(data);
      return ratio && !isOrdinaryFile(data, attachments) ? rowWidth / ratio : undefined;
    },
    defaults,
    isOrdinaryFile,
    measure: (data, fallback, _scale, attachments, unsorted) => {
      if (isOrdinaryFile(data, attachments)) return unsorted ? FILE_ROW_DIMENSIONS : FILE_ICON_DIMENSIONS;
      const frameRatio = getFileImageFrameRatio(data);
      if (!frameRatio) return null;
      const width = getSafeItemDimension(data.width, fallback.width);
      const height = width / frameRatio;
      return Number.isFinite(height) && height > 0 ? { width, height } : null;
    }
  },
  toolbar: []
} as const satisfies SharedCardDefinition;

declare module '../../shared/cards/types' {
  interface CardModules { file: typeof card }
}

export default card;
