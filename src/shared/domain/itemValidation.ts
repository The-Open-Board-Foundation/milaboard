import { isValidGitAttachments, isValidGitCardData } from './gitCard';
import { BOARD_ITEM_TYPE_SET, canBeColumnCard, ITEM_TYPES, supportsAttachedComments, supportsGitAttachments } from './itemTypes';
import { isValidBoardCoverImageUrl } from './containerContent';
import { MAX_BOARD_DATA_BYTES, MAX_BOARD_ITEMS, MAX_BOARD_REQUEST_BYTES, MAX_ITEM_DATA_BYTES } from './limits';
import { hasValidItemSection, itemSection } from './itemSections';
import { isPlainTextNoteWithinLimits, normalizeNoteData, validateNoteContent } from './noteContent';
import { normalizeDocumentData } from './documentContent';
import { validateTodoTasks } from './todoContent';
import { isValidCommentCreatorId, validateCommentMessages } from './commentContent';
import { isColumnBackgroundColor, isItemAccentColor, isNoteBackgroundColor } from './itemColor';
import { validateTableContent } from './tableContent';
import { isValidColorSwatchData } from './colorSwatch';
import { isValidLinkMedia } from './linkMedia';
import { isValidLinkImageSize } from './linkImage';
import { isLabelableItemType, isValidItemLabelIds } from './itemLabels';
import { DEFAULT_ITEM_DIMENSIONS } from './itemGeometry';
import { LINE_WEIGHTS, MAX_LINE_LABEL_LENGTH } from './lineStyle';
import { isValidLineCurve } from './lineCurve';
import { isValidLineAnchor } from './lineEndpoints';
import { validateItemReactions } from './itemReactions';

const ID_PATTERN = /^[0-9A-Za-z_-]{1,128}$/;
const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
export const isValidSyncDuplicatePrompt = (value: unknown) => isObject(value)
  && Object.keys(value).length === 3
  && Object.keys(value).every(key => ['state', 'sourceBoardId', 'sourceItemId'].includes(key))
  && (value.state === 'pending' || value.state === 'dismissed')
  && typeof value.sourceBoardId === 'string' && ID_PATTERN.test(value.sourceBoardId)
  && typeof value.sourceItemId === 'string' && ID_PATTERN.test(value.sourceItemId);
export const MAX_FILE_CARD_TITLE_LENGTH = 255;
const ATTACHMENT_ID_PATTERN = /^att_[0-9A-Za-z_-]{16,128}$/;
const isFinitePoint = (point: unknown): point is Record<string, unknown> => isObject(point) && Number.isFinite(point.x) && Number.isFinite(point.y);
const validOptionalString = (data: Record<string, unknown>, field: string) => data[field] === undefined || typeof data[field] === 'string';
const validOptionalBoolean = (data: Record<string, unknown>, field: string) => data[field] === undefined || typeof data[field] === 'boolean';
const validDimension = (data: Record<string, unknown>, field: string) => data[field] === undefined || (typeof data[field] === 'number' && Number.isFinite(data[field]) && data[field] > 0);
const defaultRegisterId = (id: unknown) => (typeof id === 'string' ? null : 'Invalid entity id.');

const validateArrowEndpoint = (data: Record<string, unknown>, idField: string, pointField: string) => {
  const id = data[idField];
  const point = data[pointField];
  if (id !== undefined && id !== null) return typeof id === 'string' && id.length > 0 && (point === undefined || point === null);
  return isFinitePoint(point);
};

const validateCard = (card: unknown, registerId: (id: unknown) => string | null, options: ValidationOptions): string | null => {
  if (!isObject(card) || typeof card.id !== 'string' || !ID_PATTERN.test(card.id)) return 'Every column card must have a valid id.';
  if (!BOARD_ITEM_TYPE_SET.has(card.type) || !canBeColumnCard(card) || !isObject(card.data)) return `Column card ${card.id} has an unsupported type or data.`;
  const idError = registerId(card.id);
  if (idError) return idError;
  return validateItemDataInternal(card, { ...options, nested: true, registerId });
};

type ValidationOptions = { nested?: boolean; allowRedactedShortcut?: boolean; registerId?: (id: unknown) => string | null };

const validateItemDataInternal = (item: unknown, { nested = false, allowRedactedShortcut = false, registerId = defaultRegisterId }: ValidationOptions = {}): string | null => {
  if (!isObject(item) || !BOARD_ITEM_TYPE_SET.has(item.type) || !isObject(item.data)) return 'Item type or data is invalid.';
  if (nested && Object.hasOwn(item, 'section')) return `Nested item ${item.id || ''} cannot have a section.`;
  if (!nested && !hasValidItemSection(item)) return `Item ${item.id || ''} has an invalid section.`;
  if (!nested && (!Number.isFinite(item.x) || !Number.isFinite(item.y))) return `Item ${item.id || ''} has invalid coordinates.`;

  const data = item.data;
  if (data.gitAttachments !== undefined && (!supportsGitAttachments(item.type) || !isValidGitAttachments(data.gitAttachments))) {
    return `Item ${item.id || ''} has invalid Git attachments.`;
  }
  const reactionError = validateItemReactions(data.reactions);
  if (reactionError) return `Item ${item.id || ''} has invalid reactions.`;
  for (const field of ['width', 'height', 'originalWidth', 'originalHeight']) {
    if (!validDimension(data, field)) return `Item ${item.id || ''} has invalid ${field}.`;
  }

  if (item.type === ITEM_TYPES.ARROW) {
    if (!validateArrowEndpoint(data, 'startId', 'startPoint') || !validateArrowEndpoint(data, 'endId', 'endPoint')) {
      return `Arrow ${item.id || ''} must have valid start and end points.`;
    }
    for (const field of ['startAnchor', 'endAnchor']) {
      if (data[field] !== undefined && (!data[field === 'startAnchor' ? 'startId' : 'endId'] || !isValidLineAnchor(data[field]))) return `Arrow ${item.id || ''} has an invalid ${field}.`;
    }
    if (data.cpOffset !== undefined && (!isObject(data.cpOffset) || !Number.isFinite(data.cpOffset.x) || !Number.isFinite(data.cpOffset.y))) {
      return `Arrow ${item.id || ''} has an invalid curve offset.`;
    }
    if (data.lineCurve !== undefined && !isValidLineCurve(data.lineCurve)) return `Arrow ${item.id || ''} has invalid curve data.`;
    if (!validOptionalBoolean(data, 'endArrow')) return `Arrow ${item.id || ''} has an invalid end arrow setting.`;
    if (!validOptionalBoolean(data, 'startArrow') || !validOptionalBoolean(data, 'lineLabelEnabled')) return `Arrow ${item.id || ''} has an invalid line setting.`;
    if (data.lineStyle !== undefined && !(data.lineStyle === 'solid' || data.lineStyle === 'dashed')) return `Arrow ${item.id || ''} has an invalid line style.`;
    if (data.lineWeight !== undefined && !(typeof data.lineWeight === 'number' && LINE_WEIGHTS.includes(data.lineWeight))) return `Arrow ${item.id || ''} has an invalid line weight.`;
    if (data.color != null && !isItemAccentColor(data.color)) return `Arrow ${item.id || ''} has an invalid color.`;
    if (data.lineLabel !== undefined && (typeof data.lineLabel !== 'string' || data.lineLabel.length > MAX_LINE_LABEL_LENGTH)) return `Arrow ${item.id || ''} has an invalid label.`;
  }
  if (item.type !== ITEM_TYPES.COLUMN && data.cards !== undefined) return `Item ${item.id || ''} cannot contain column cards.`;
  if (!isLabelableItemType(item) && data.labels !== undefined) return `Item ${item.id || ''} cannot contain labels.`;
  if (isLabelableItemType(item) && data.labels !== undefined && !isValidItemLabelIds(data.labels)) {
    const labelType = item.type === ITEM_TYPES.LINK ? 'Link' : item.type === ITEM_TYPES.NOTE ? 'Note' : 'Document';
    return `${labelType} ${item.id || ''} has invalid labels.`;
  }
  if (!supportsAttachedComments(item.type) && data.attachedComments !== undefined) {
    return `Item ${item.id || ''} cannot contain attached comments.`;
  }

  if (item.type === ITEM_TYPES.NOTE) {
    const normalized = normalizeNoteData(data);
    if (!normalized) return `Note ${item.id || ''} has invalid content.`;
    if (!validDimension(data, 'minHeight')) return `Note ${item.id || ''} has invalid minHeight.`;
    if (data.widthGU !== undefined && !validDimension(data, 'widthGU')) return `Note ${item.id || ''} has invalid widthGU.`;
    if (!validOptionalBoolean(data, 'autoHeight')) return `Note ${item.id || ''} has invalid autoHeight.`;
    for (const field of ['minHeightGU', 'maxHeightGU']) {
      if (data[field] !== undefined && !validDimension(data, field)) return `Note ${item.id || ''} has invalid ${field}.`;
    }
    if (data.color !== undefined && data.color !== null && !isItemAccentColor(data.color)) {
      return `Note ${item.id || ''} has an invalid accent color.`;
    }
    if (data.backgroundColor !== undefined && !isNoteBackgroundColor(data.backgroundColor)) {
      return `Note ${item.id || ''} has an invalid background color.`;
    }
    if (data.syncDuplicatePrompt !== undefined && !isValidSyncDuplicatePrompt(data.syncDuplicatePrompt)) {
      return `Note ${item.id || ''} has invalid duplicate prompt data.`;
    }
  }
  if (item.type === ITEM_TYPES.DOCUMENT) {
    if (!normalizeDocumentData(data)) return `Document ${item.id || ''} has invalid content or title.`;
    if (!validDimension(data, 'minHeight')) return `Document ${item.id || ''} has invalid minHeight.`;
    if (data.color !== undefined && data.color !== null && !isItemAccentColor(data.color)) {
      return `Document ${item.id || ''} has an invalid accent color.`;
    }
    if (data.backgroundColor !== undefined && !isNoteBackgroundColor(data.backgroundColor)) {
      return `Document ${item.id || ''} has an invalid background color.`;
    }
    if (data.syncDuplicatePrompt !== undefined && !isValidSyncDuplicatePrompt(data.syncDuplicatePrompt)) {
      return `Document ${item.id || ''} has invalid duplicate prompt data.`;
    }
  }
  if (item.type !== ITEM_TYPES.NOTE && item.type !== ITEM_TYPES.DOCUMENT && Object.hasOwn(data, 'syncDuplicatePrompt')) {
    return `Item ${item.id || ''} cannot contain duplicate prompt data.`;
  }
  if (item.type === ITEM_TYPES.LINK) {
    if (data.git !== undefined && data.git !== null && !isValidGitCardData(data.git)) return `Link ${item.id || ''} has invalid Git details.`;
    if (data.color !== undefined && data.color !== null && !isItemAccentColor(data.color)) return `Link ${item.id || ''} has an invalid accent color.`;
    if (data.imageSize !== undefined && data.imageSize !== null && !isValidLinkImageSize(data.imageSize)) return `Link ${item.id || ''} has invalid image dimensions.`;
    if (data.imageFrameSize !== undefined && data.imageFrameSize !== null
      && (data.mediaType === 'RICH' || !isValidLinkImageSize(data.imageFrameSize))) {
      return `Link ${item.id || ''} has invalid image frame dimensions.`;
    }
    if (data.linkType !== undefined && !(typeof data.linkType === 'string' && ['audio', 'video'].includes(data.linkType))) return `Link ${item.id || ''} has an invalid link type.`;
    if (data.mediaType !== undefined && !(typeof data.mediaType === 'string' && ['RICH', 'NO_MEDIA', 'IMAGE'].includes(data.mediaType))) return `Link ${item.id || ''} has an invalid media type.`;
    if (data.mediaOnlyDisplay !== undefined
      && !(typeof data.mediaOnlyDisplay === 'string' && ['showAll', 'mediaOnly-tooSmall', 'mediaOnly-preference'].includes(data.mediaOnlyDisplay))) {
      return `Link ${item.id || ''} has an invalid media display setting.`;
    }
    if (data.media !== undefined && data.media !== null && !isValidLinkMedia(data.media)) return `Link ${item.id || ''} has invalid provider media.`;
    if (data.mediaType === 'RICH' && !isValidLinkMedia(data.media)) return `Link ${item.id || ''} is missing valid provider media.`;
    if (data.media !== undefined && data.media !== null && data.mediaType !== 'RICH') return `Link ${item.id || ''} has provider media without RICH media type.`;
    if (!validDimension(data, 'widthGU')) return `Link ${item.id || ''} has invalid widthGU.`;
    if (!validDimension(data, 'minHeight')) return `Link ${item.id || ''} has invalid minHeight.`;
    if (data.caption !== undefined
      && !(typeof data.caption === 'string'
        ? isPlainTextNoteWithinLimits(data.caption)
        : !validateNoteContent(data.caption))) return `Link ${item.id || ''} has invalid caption.`;
    if (!validOptionalBoolean(data, 'showCaption')) return `Link ${item.id || ''} has invalid caption visibility.`;
    if (!validOptionalBoolean(data, 'showMedia')) return `Link ${item.id || ''} has invalid media visibility.`;
    if (!(data.url === undefined || typeof data.url === 'string' || ((typeof data.linkType === 'string' && ['audio', 'video'].includes(data.linkType)) && data.url === null))) {
      return `Link ${item.id || ''} has invalid url.`;
    }
    if ((typeof data.linkType === 'string' && ['audio', 'video'].includes(data.linkType))
      && (typeof data.widthGU !== 'number' || !Number.isFinite(data.widthGU) || data.widthGU <= 0 || typeof data.minHeight !== 'number' || !Number.isFinite(data.minHeight) || data.minHeight <= 0)) {
      return `Media link ${item.id || ''} has invalid dimensions.`;
    }
    for (const field of ['title', 'description', 'image', 'icon', 'siteName']) {
      if (!validOptionalString(data, field)) return `Link ${item.id || ''} has invalid ${field}.`;
    }
  }
  if (supportsAttachedComments(item.type)) {
    if (data.attachedComments !== undefined && !Array.isArray(data.attachedComments)) {
      return `${item.type} ${item.id || ''} attached comments must be an array.`;
    }
    if ((data.attachedComments?.length || 0) > MAX_BOARD_ITEMS) return `${item.type} ${item.id || ''} has too many attached comments.`;
    for (const thread of data.attachedComments || []) {
      if (!isObject(thread) || typeof thread.id !== 'string' || !ID_PATTERN.test(thread.id)
        || thread.type !== ITEM_TYPES.COMMENT || !isObject(thread.data) || Object.hasOwn(thread, 'section')
        || (thread.taskId !== undefined && (item.type !== ITEM_TYPES.TODO || typeof thread.taskId !== 'string'
          || !Array.isArray(data.tasks) || !data.tasks.some((task: unknown) => isObject(task) && task.id === thread.taskId)))
        || ((thread.x !== undefined || thread.y !== undefined)
          && (!Number.isFinite(thread.x) || !Number.isFinite(thread.y)))) {
        return `${item.type} ${item.id || ''} has an invalid attached comment.`;
      }
      const idError = registerId(thread.id);
      if (idError) return idError;
      const threadError: string | null = validateItemDataInternal(thread, { nested: true, allowRedactedShortcut, registerId });
      if (threadError) return `Attached comment ${thread.id} is invalid: ${threadError}`;
    }
  }
  if (item.type === ITEM_TYPES.FILE) {
    if (data.attachmentId !== null
      && (typeof data.attachmentId !== 'string' || !ATTACHMENT_ID_PATTERN.test(data.attachmentId))) {
      return `File ${item.id || ''} must have a valid attachment id or be an empty placeholder.`;
    }
    if (data.title !== undefined && (typeof data.title !== 'string' || data.title.length > MAX_FILE_CARD_TITLE_LENGTH)) {
      return `File ${item.id || ''} has an invalid title.`;
    }
    if (!validDimension(data, 'imageAspectRatio')
      || (data.imageAspectRatio !== undefined
        && (typeof data.imageAspectRatio !== 'number' || (data.width !== undefined && data.width !== null && typeof data.width !== 'number')
          || !Number.isFinite((data.width ?? DEFAULT_ITEM_DIMENSIONS.file.width) / data.imageAspectRatio)
          || (data.width ?? DEFAULT_ITEM_DIMENSIONS.file.width) / data.imageAspectRatio <= 0))) {
      return `File ${item.id || ''} has an invalid image aspect ratio.`;
    }
    if (data.caption !== undefined && validateNoteContent(data.caption)) return `File ${item.id || ''} has an invalid caption.`;
    if (!validOptionalBoolean(data, 'showCaption')) return `File ${item.id || ''} has invalid caption visibility.`;
    for (const field of ['name', 'filename', 'size', 'mimeType', 'mediaType', 'bytes', 'blob', 'dataUrl', 'base64']) {
      if (Object.hasOwn(data, field)) return `File ${item.id || ''} cannot store attachment metadata or bytes in board data.`;
    }
  }
      if (item.type === ITEM_TYPES.BOARD || item.type === ITEM_TYPES.SHORTCUT) {
        const kind = item.type === ITEM_TYPES.BOARD ? 'Board' : 'Shortcut';
        if (item.type === ITEM_TYPES.SHORTCUT
          && !(data.targetBoardId === undefined && allowRedactedShortcut)
          && (typeof data.targetBoardId !== 'string' || !data.targetBoardId)) {
          return `Shortcut ${item.id || ''} must have a target board id.`;
        }
        for (const field of ['label', 'color', 'icon']) {
          if (!validOptionalString(data, field)) return `${kind} ${item.id || ''} has invalid ${field}.`;
        }
        if (data.coverAttachmentId !== undefined && data.coverAttachmentId !== null
          && (typeof data.coverAttachmentId !== 'string' || !ATTACHMENT_ID_PATTERN.test(data.coverAttachmentId))) {
          return `${kind} ${item.id || ''} has an invalid cover attachment id.`;
        }
        if (data.coverImage !== undefined && data.coverImage !== null && !isValidBoardCoverImageUrl(data.coverImage)) {
          return `${kind} ${item.id || ''} has an invalid cover image URL.`;
        }
      }
      if (item.type === ITEM_TYPES.TODO) {
        const taskError = validateTodoTasks(data.tasks);
        if (taskError) return taskError;
        if (data.color !== undefined && data.color !== null && !isItemAccentColor(data.color)) {
          return `To-do ${item.id || ''} has an invalid accent color.`;
        }
        if (!validOptionalString(data, 'title') || !validOptionalBoolean(data, 'showTitle')
          || !validOptionalBoolean(data, 'titlePromptDismissed') || !validOptionalBoolean(data, 'deleteTasksDismissed')) {
          return `To-do ${item.id || ''} has invalid settings.`;
        }
      }
      if (item.type === ITEM_TYPES.TABLE) {
        const tableError = validateTableContent(data);
        if (tableError) return `Table ${item.id || ''} has invalid content: ${tableError}`;
      }
      if (item.type === ITEM_TYPES.COLOR && !isValidColorSwatchData(data)) {
        return `Color swatch ${item.id || ''} has invalid color data.`;
      }
      if (item.type === ITEM_TYPES.COMMENT) {
        const messageError = validateCommentMessages(data.messages);
        if (messageError) return messageError;
        if (data.creatorId !== undefined && !isValidCommentCreatorId(data.creatorId)) {
          return `Comment ${item.id || ''} has an invalid creator id.`;
        }
        if (data.color !== undefined && data.color !== null && !isItemAccentColor(data.color)) {
          return `Comment ${item.id || ''} has an invalid accent color.`;
        }
        if (!validOptionalBoolean(data, 'collapsed')) return `Comment ${item.id || ''} has an invalid collapsed state.`;
      }
      if (item.type === ITEM_TYPES.COLUMN) {
        if (data.cards !== undefined && !Array.isArray(data.cards)) return `Column ${item.id || ''} cards must be an array.`;
        for (const card of data.cards || []) {
          const cardError: string | null = validateCard(card, registerId, { allowRedactedShortcut });
          if (cardError) return cardError;
        }
        if (!validOptionalString(data, 'title')) return `Column ${item.id || ''} has invalid title.`;
        if (!validOptionalBoolean(data, 'collapsed')) return `Column ${item.id || ''} has invalid collapsed state.`;
        if (data.color !== undefined && data.color !== null && !isItemAccentColor(data.color)) {
          return `Column ${item.id || ''} has an invalid accent color.`;
        }
        if (data.backgroundColor !== undefined && !isColumnBackgroundColor(data.backgroundColor)) {
          return `Column ${item.id || ''} has an invalid background color.`;
        }
      }
      if (item.type === ITEM_TYPES.DRAW) {
        if (!validOptionalBoolean(data, 'scaleStrokes')) return `Drawing ${item.id || ''} has invalid stroke scaling.`;
        if (data.scaleStrokes === true && !(typeof data.width === 'number' && data.width > 2)) return `Drawing ${item.id || ''} must have a positive inner width.`;
        if (typeof data.width !== 'number' || !Number.isFinite(data.width) || data.width <= 0 || typeof data.height !== 'number' || !Number.isFinite(data.height) || data.height <= 0
          || typeof data.originalWidth !== 'number' || !Number.isFinite(data.originalWidth) || data.originalWidth <= 0 || typeof data.originalHeight !== 'number' || !Number.isFinite(data.originalHeight) || data.originalHeight <= 0) {
          return `Drawing ${item.id || ''} must have positive dimensions.`;
        }
        if (!Array.isArray(data.strokes)) return `Drawing ${item.id || ''} strokes must be an array.`;
        for (const stroke of data.strokes) {
          if (!isObject(stroke) || !Array.isArray(stroke.points) || stroke.points.length === 0) return `Drawing ${item.id || ''} has an invalid stroke.`;
          if (stroke.id !== undefined && (typeof stroke.id !== 'string' || !ID_PATTERN.test(stroke.id))) return `Drawing ${item.id || ''} has an invalid stroke id.`;
          if (stroke.color !== undefined && typeof stroke.color !== 'string') return `Drawing ${item.id || ''} has an invalid stroke color.`;
          if (stroke.size !== undefined && (typeof stroke.size !== 'number' || !Number.isFinite(stroke.size) || stroke.size <= 0)) return `Drawing ${item.id || ''} has an invalid stroke size.`;
          if (stroke.hasPressure !== undefined && typeof stroke.hasPressure !== 'boolean') return `Drawing ${item.id || ''} has invalid pressure settings.`;
          for (const field of ['thinning', 'smoothing', 'streamline']) {
            if (stroke[field] !== undefined && (typeof stroke[field] !== 'number' || !Number.isFinite(stroke[field]) || stroke[field] < 0 || stroke[field] > 1)) {
              return `Drawing ${item.id || ''} has invalid ${field} settings.`;
            }
          }
          if (!stroke.points.every((point: unknown) => isFinitePoint(point)
            && (point.pressure === undefined || (typeof point.pressure === 'number' && Number.isFinite(point.pressure) && point.pressure >= 0 && point.pressure <= 1)))) {
            return `Drawing ${item.id || ''} has invalid stroke points.`;
          }
        }
      }
      return null;
    };

    /** Return an error string when known item fields are invalid, otherwise null. */
    export const validateItemData = (item: unknown, { nested = false, allowRedactedShortcut = false }: ValidationOptions = {}) => (
      validateItemDataInternal(item, { nested, allowRedactedShortcut })
    );

    /** Validate a complete imported board, including nested ids and arrow targets. */
    export const validateImportedItems = (items: unknown) => {
      if (!Array.isArray(items)) return 'Board items must be an array.';
      const ids = new Set<unknown>();
      const registerId = (id: unknown) => {
        if (ids.has(id)) return `Duplicate item id: ${id}.`;
        ids.add(id);
        return null;
      };
      const placements = new Map<unknown, { item: Record<string, unknown>; section: unknown }>();
      if (items.length > MAX_BOARD_ITEMS) return `A board may contain at most ${MAX_BOARD_ITEMS} items.`;
      let totalDataBytes = 0;
      for (const item of items) {
        if (!isObject(item) || typeof item.id !== 'string' || !ID_PATTERN.test(item.id)) return 'Every item must have a valid id.';
        const idError = registerId(item.id);
        if (idError) return idError;
        placements.set(item.id, { item, section: itemSection(item) });
        let dataBytes;
        try { dataBytes = new TextEncoder().encode(JSON.stringify(item.data)).byteLength; }
        catch { return `Item ${item.id} contains invalid data.`; }
        if (dataBytes > MAX_ITEM_DATA_BYTES) return `Item ${item.id} contains too much data.`;
        totalDataBytes += dataBytes;
        if (totalDataBytes > MAX_BOARD_DATA_BYTES) return 'Board item data is too large.';
        const error = validateItemDataInternal(item, { registerId });
        if (error) return error;
        if (item.type === ITEM_TYPES.COLUMN && isObject(item.data) && Array.isArray(item.data.cards)) {
          for (const card of item.data.cards) placements.set(card.id, { item: card, section: itemSection(item) });
        }
      }
      try {
        if (new TextEncoder().encode(JSON.stringify(items)).byteLength > MAX_BOARD_REQUEST_BYTES) return 'Board backup is too large.';
      } catch { return 'Board items contain invalid data.'; }
      for (const item of items) {
        if (item.type !== ITEM_TYPES.ARROW) continue;
        for (const field of ['startId', 'endId']) {
          const target = item.data[field];
          if (target !== undefined && target !== null && !placements.has(target)) return `Arrow ${item.id} points to an unavailable item.`;
          if (target !== undefined && target !== null && placements.get(target)?.item.type === ITEM_TYPES.ARROW) {
            return `Arrow ${item.id} cannot point to another arrow.`;
          }
          if (target !== undefined && target !== null
            && itemSection(item) !== placements.get(target)?.section) {
            return `Arrow ${item.id} cannot connect across item sections.`;
          }
        }
      }
      return null;
    };
