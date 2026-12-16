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
import { isValidMapLocation } from './linkContent';
import { isValidLinkMedia } from './linkMedia';
import { isValidImageAspectRatio } from './fileImageFrame';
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
const isPositiveDimension = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value > 0;
const validDimension = (data: Record<string, unknown>, field: string) => data[field] === undefined || isPositiveDimension(data[field]);
const DIMENSION_FIELDS = ['width', 'height', 'originalWidth', 'originalHeight'];
const isMediaLinkType = (value: unknown) => value === 'audio' || value === 'video';
const validAccentColor = (value: unknown) => value == null || isItemAccentColor(value);
const defaultRegisterId = (id: unknown) => (typeof id === 'string' ? null : 'Invalid entity id.');

const validateArrowEndpoint = (data: Record<string, unknown>, idField: string, pointField: string) => {
  const id = data[idField];
  const point = data[pointField];
  if (id !== undefined && id !== null) return typeof id === 'string' && id.length > 0 && (point === undefined || point === null);
  return isFinitePoint(point);
};

const validateCard = (card: unknown, registerId: RegisterId, options: ValidationOptions): string | null => {
  if (!isObject(card) || typeof card.id !== 'string' || !ID_PATTERN.test(card.id)) return 'Every column card must have a valid id.';
  if (!BOARD_ITEM_TYPE_SET.has(card.type) || !canBeColumnCard(card) || !isObject(card.data)) return `Column card ${card.id} has an unsupported type or data.`;
  const idError = registerId(card.id);
  if (idError) return idError;
  return validateItemDataInternal(card, { ...options, nested: true, registerId });
};

type RegisterId = (id: unknown) => string | null;
type ValidationOptions = { nested?: boolean; allowRedactedShortcut?: boolean; registerId?: RegisterId };

type ItemRecord = Record<string, unknown>;

const validateItemPlacement = (item: ItemRecord, nested: boolean): string | null => {
  if (nested && Object.hasOwn(item, 'section')) return `Nested item ${item.id || ''} cannot have a section.`;
  if (!nested && !hasValidItemSection(item)) return `Item ${item.id || ''} has an invalid section.`;
  if (!nested && (!Number.isFinite(item.x) || !Number.isFinite(item.y))) return `Item ${item.id || ''} has invalid coordinates.`;
  return null;
};

const validateCommonData = (item: ItemRecord, data: ItemRecord): string | null => {
  if (data.gitAttachments !== undefined && (!supportsGitAttachments(item.type) || !isValidGitAttachments(data.gitAttachments))) {
    return `Item ${item.id || ''} has invalid Git attachments.`;
  }
  const reactionError = validateItemReactions(data.reactions);
  if (reactionError) return `Item ${item.id || ''} has invalid reactions.`;
  for (const field of DIMENSION_FIELDS) {
    if (!validDimension(data, field)) return `Item ${item.id || ''} has invalid ${field}.`;
  }
  return null;
};

const validateArrowAppearance = (id: unknown, data: ItemRecord): string | null => {
  if (!validOptionalBoolean(data, 'endArrow')) return `Arrow ${id} has an invalid end arrow setting.`;
  if (!validOptionalBoolean(data, 'startArrow') || !validOptionalBoolean(data, 'lineLabelEnabled')) return `Arrow ${id} has an invalid line setting.`;
  if (data.lineStyle !== undefined && !(data.lineStyle === 'solid' || data.lineStyle === 'dashed')) return `Arrow ${id} has an invalid line style.`;
  if (data.lineWeight !== undefined && !(typeof data.lineWeight === 'number' && LINE_WEIGHTS.includes(data.lineWeight))) return `Arrow ${id} has an invalid line weight.`;
  if (!validAccentColor(data.color)) return `Arrow ${id} has an invalid color.`;
  if (data.lineLabel !== undefined && (typeof data.lineLabel !== 'string' || data.lineLabel.length > MAX_LINE_LABEL_LENGTH)) return `Arrow ${id} has an invalid label.`;
  return null;
};

const validateArrowData = (item: ItemRecord, data: ItemRecord): string | null => {
  const id = item.id || '';
  if (!validateArrowEndpoint(data, 'startId', 'startPoint') || !validateArrowEndpoint(data, 'endId', 'endPoint')) {
    return `Arrow ${id} must have valid start and end points.`;
  }
  for (const [anchor, endpoint] of [['startAnchor', 'startId'], ['endAnchor', 'endId']]) {
    if (data[anchor] !== undefined && (!data[endpoint] || !isValidLineAnchor(data[anchor]))) return `Arrow ${id} has an invalid ${anchor}.`;
  }
  if (data.cpOffset !== undefined && !isFinitePoint(data.cpOffset)) {
    return `Arrow ${id} has an invalid curve offset.`;
  }
  if (data.lineCurve !== undefined && !isValidLineCurve(data.lineCurve)) return `Arrow ${id} has invalid curve data.`;
  return validateArrowAppearance(id, data);
};

const validateItemFields = (item: ItemRecord, data: ItemRecord): string | null => {
  if (item.type !== ITEM_TYPES.COLUMN && data.cards !== undefined) return `Item ${item.id || ''} cannot contain column cards.`;
  if (data.labels !== undefined && !isLabelableItemType(item)) return `Item ${item.id || ''} cannot contain labels.`;
  if (data.labels !== undefined && !isValidItemLabelIds(data.labels)) {
    const labelType = item.type === ITEM_TYPES.COLOR ? 'Color swatch'
      : item.type === ITEM_TYPES.LINK ? 'Link' : item.type === ITEM_TYPES.NOTE ? 'Note'
        : item.type === ITEM_TYPES.DOCUMENT ? 'Document' : 'Item';
    return `${labelType} ${item.id || ''} has invalid labels.`;
  }
  if (!supportsAttachedComments(item.type) && data.attachedComments !== undefined) {
    return `Item ${item.id || ''} cannot contain attached comments.`;
  }
  return null;
};

const validateTextCardStyle = (item: ItemRecord, data: ItemRecord, kind: string): string | null => {
  if (!validAccentColor(data.color)) {
    return `${kind} ${item.id || ''} has an invalid accent color.`;
  }
  if (data.backgroundColor !== undefined && !isNoteBackgroundColor(data.backgroundColor)) {
    return `${kind} ${item.id || ''} has an invalid background color.`;
  }
  if (data.syncDuplicatePrompt !== undefined && !isValidSyncDuplicatePrompt(data.syncDuplicatePrompt)) {
    return `${kind} ${item.id || ''} has invalid duplicate prompt data.`;
  }
  return null;
};

const validateNoteData = (item: ItemRecord, data: ItemRecord): string | null => {
  const normalized = normalizeNoteData(data);
  if (!normalized) return `Note ${item.id || ''} has invalid content.`;
  if (!validDimension(data, 'minHeight')) return `Note ${item.id || ''} has invalid minHeight.`;
  if (data.widthGU !== undefined && !validDimension(data, 'widthGU')) return `Note ${item.id || ''} has invalid widthGU.`;
  if (!validOptionalBoolean(data, 'autoHeight')) return `Note ${item.id || ''} has invalid autoHeight.`;
  for (const field of ['minHeightGU', 'maxHeightGU']) {
    if (data[field] !== undefined && !validDimension(data, field)) return `Note ${item.id || ''} has invalid ${field}.`;
  }
  return validateTextCardStyle(item, data, 'Note');
};

const validateDocumentData = (item: ItemRecord, data: ItemRecord): string | null => {
  if (!normalizeDocumentData(data)) return `Document ${item.id || ''} has invalid content or title.`;
  if (!validDimension(data, 'minHeight')) return `Document ${item.id || ''} has invalid minHeight.`;
  return validateTextCardStyle(item, data, 'Document');
};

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
  if (!(data.url === undefined || typeof data.url === 'string' || (isMediaLinkType(data.linkType) && data.url === null))) {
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

const validAttachedThreadShape = (thread: ItemRecord): thread is ItemRecord & { id: string } =>
  typeof thread.id === 'string' && ID_PATTERN.test(thread.id)
  && thread.type === ITEM_TYPES.COMMENT && isObject(thread.data) && !Object.hasOwn(thread, 'section')
  && ((thread.x === undefined && thread.y === undefined)
    || (Number.isFinite(thread.x) && Number.isFinite(thread.y)));

const validAttachedThreadTask = (thread: ItemRecord, item: ItemRecord, data: ItemRecord) =>
  thread.taskId === undefined || (item.type === ITEM_TYPES.TODO && typeof thread.taskId === 'string'
    && Array.isArray(data.tasks) && data.tasks.some((task: unknown) => isObject(task) && task.id === thread.taskId));

const validateAttachedComments = (item: ItemRecord, data: ItemRecord, registerId: RegisterId, allowRedactedShortcut: boolean): string | null => {
  if (data.attachedComments !== undefined && !Array.isArray(data.attachedComments)) {
    return `${item.type} ${item.id || ''} attached comments must be an array.`;
  }
  const threads = data.attachedComments ?? [];
  if (threads.length > MAX_BOARD_ITEMS) return `${item.type} ${item.id || ''} has too many attached comments.`;
  for (const thread of threads) {
    if (!isObject(thread) || !validAttachedThreadShape(thread)
      || !validAttachedThreadTask(thread, item, data)) {
      return `${item.type} ${item.id || ''} has an invalid attached comment.`;
    }
    const idError = registerId(thread.id);
    if (idError) return idError;
    const threadError: string | null = validateItemDataInternal(thread, { nested: true, allowRedactedShortcut, registerId });
    if (threadError) return `Attached comment ${thread.id} is invalid: ${threadError}`;
  }
  return null;
};

const validateFileAspectRatio = (id: unknown, data: ItemRecord): string | null => {
  if (!validDimension(data, 'imageAspectRatio')
    || (data.imageAspectRatio !== undefined
      && (typeof data.imageAspectRatio !== 'number' || (data.width !== undefined && data.width !== null && typeof data.width !== 'number')
        || !Number.isFinite((data.width ?? DEFAULT_ITEM_DIMENSIONS.file.width) / data.imageAspectRatio)
        || (data.width ?? DEFAULT_ITEM_DIMENSIONS.file.width) / data.imageAspectRatio <= 0))) {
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
      || !isValidImageAspectRatio(Number(data.width ?? DEFAULT_ITEM_DIMENSIONS.file.width) / data.imageFrameAspectRatio))) {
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

const validOptionalAttachmentId = (id: unknown) =>
  id == null || (typeof id === 'string' && ATTACHMENT_ID_PATTERN.test(id));

const validateBoardReferenceData = (item: ItemRecord, data: ItemRecord, allowRedactedShortcut: boolean): string | null => {
  const id = item.id || '';
  const kind = item.type === ITEM_TYPES.BOARD ? 'Board' : 'Shortcut';
  if (item.type === ITEM_TYPES.SHORTCUT
    && !(data.targetBoardId === undefined && allowRedactedShortcut)
    && (typeof data.targetBoardId !== 'string' || !data.targetBoardId)) {
    return `Shortcut ${id} must have a target board id.`;
  }
  for (const field of ['label', 'color', 'icon']) {
    if (!validOptionalString(data, field)) return `${kind} ${id} has invalid ${field}.`;
  }
  if (!validOptionalAttachmentId(data.coverAttachmentId)) {
    return `${kind} ${id} has an invalid cover attachment id.`;
  }
  if (data.coverImage !== undefined && data.coverImage !== null && !isValidBoardCoverImageUrl(data.coverImage)) {
    return `${kind} ${id} has an invalid cover image URL.`;
  }
  return null;
};

const validateTodoData = (item: ItemRecord, data: ItemRecord): string | null => {
  const taskError = validateTodoTasks(data.tasks);
  if (taskError) return taskError;
  if (!validAccentColor(data.color)) {
    return `To-do ${item.id || ''} has an invalid accent color.`;
  }
  if (!validOptionalString(data, 'title') || !validOptionalBoolean(data, 'showTitle')
    || !validOptionalBoolean(data, 'titlePromptDismissed') || !validOptionalBoolean(data, 'deleteTasksDismissed')) {
    return `To-do ${item.id || ''} has invalid settings.`;
  }
  return null;
};

const validateTableData = (item: ItemRecord, data: ItemRecord): string | null => {
  const tableError = validateTableContent(data);
  if (tableError) return `Table ${item.id || ''} has invalid content: ${tableError}`;
  return null;
};

const validateCommentData = (item: ItemRecord, data: ItemRecord): string | null => {
  const messageError = validateCommentMessages(data.messages);
  if (messageError) return messageError;
  if (data.creatorId !== undefined && !isValidCommentCreatorId(data.creatorId)) {
    return `Comment ${item.id || ''} has an invalid creator id.`;
  }
  if (!validAccentColor(data.color)) {
    return `Comment ${item.id || ''} has an invalid accent color.`;
  }
  if (!validOptionalBoolean(data, 'collapsed')) return `Comment ${item.id || ''} has an invalid collapsed state.`;
  return null;
};

const validateColumnData = (item: ItemRecord, data: ItemRecord, registerId: RegisterId, allowRedactedShortcut: boolean): string | null => {
  if (data.cards !== undefined && !Array.isArray(data.cards)) return `Column ${item.id || ''} cards must be an array.`;
  for (const card of data.cards || []) {
    const cardError: string | null = validateCard(card, registerId, { allowRedactedShortcut });
    if (cardError) return cardError;
  }
  if (!validOptionalString(data, 'title')) return `Column ${item.id || ''} has invalid title.`;
  if (!validOptionalBoolean(data, 'collapsed')) return `Column ${item.id || ''} has invalid collapsed state.`;
  if (!validAccentColor(data.color)) {
    return `Column ${item.id || ''} has an invalid accent color.`;
  }
  if (data.backgroundColor !== undefined && !isColumnBackgroundColor(data.backgroundColor)) {
    return `Column ${item.id || ''} has an invalid background color.`;
  }
  return null;
};

const validateDrawingSmoothing = (id: unknown, stroke: ItemRecord): string | null => {
  for (const field of ['thinning', 'smoothing', 'streamline']) {
    if (stroke[field] !== undefined && (typeof stroke[field] !== 'number' || !Number.isFinite(stroke[field]) || stroke[field] < 0 || stroke[field] > 1)) {
      return `Drawing ${id} has invalid ${field} settings.`;
    }
  }
  return null;
};

const validateDrawingStroke = (item: ItemRecord, stroke: unknown): string | null => {
  const id = item.id || '';
  if (!isObject(stroke) || !Array.isArray(stroke.points) || stroke.points.length === 0) return `Drawing ${id} has an invalid stroke.`;
  if (stroke.id !== undefined && (typeof stroke.id !== 'string' || !ID_PATTERN.test(stroke.id))) return `Drawing ${id} has an invalid stroke id.`;
  if (stroke.color !== undefined && typeof stroke.color !== 'string') return `Drawing ${id} has an invalid stroke color.`;
  if (!validDimension(stroke, 'size')) return `Drawing ${id} has an invalid stroke size.`;
  if (stroke.hasPressure !== undefined && typeof stroke.hasPressure !== 'boolean') return `Drawing ${id} has invalid pressure settings.`;
  const smoothingError = validateDrawingSmoothing(id, stroke);
  if (smoothingError) return smoothingError;
  if (!stroke.points.every((point: unknown) => isFinitePoint(point)
    && (point.pressure === undefined || (typeof point.pressure === 'number' && Number.isFinite(point.pressure) && point.pressure >= 0 && point.pressure <= 1)))) {
    return `Drawing ${id} has invalid stroke points.`;
  }
  return null;
};

const validateDrawingData = (item: ItemRecord, data: ItemRecord): string | null => {
  if (!validOptionalBoolean(data, 'sketch')) return `Drawing ${item.id || ''} has an invalid sketch setting.`;
  if (!validOptionalBoolean(data, 'scaleStrokes')) return `Drawing ${item.id || ''} has invalid stroke scaling.`;
  if (data.scaleStrokes === true && !(typeof data.width === 'number' && data.width > 2)) return `Drawing ${item.id || ''} must have a positive inner width.`;
  if (!DIMENSION_FIELDS.every(field => isPositiveDimension(data[field]))) {
    return `Drawing ${item.id || ''} must have positive dimensions.`;
  }
  if (!Array.isArray(data.strokes)) return `Drawing ${item.id || ''} strokes must be an array.`;
  for (const stroke of data.strokes) {
    const error = validateDrawingStroke(item, stroke);
    if (error) return error;
  }
  return null;
};

const validatePrimaryItemData = (item: ItemRecord, data: ItemRecord) => {
  if (item.type === ITEM_TYPES.ARROW) {
    const error = validateArrowData(item, data);
    if (error) return error;
  }
  const fieldError = validateItemFields(item, data);
  if (fieldError) return fieldError;

  if (item.type === ITEM_TYPES.NOTE) {
    const error = validateNoteData(item, data);
    if (error) return error;
  } else if (item.type === ITEM_TYPES.DOCUMENT) {
    const error = validateDocumentData(item, data);
    if (error) return error;
  } else if (Object.hasOwn(data, 'syncDuplicatePrompt')) {
    return `Item ${item.id || ''} cannot contain duplicate prompt data.`;
  }
  if (item.type === ITEM_TYPES.LINK) {
    const error = validateLinkData(item, data);
    if (error) return error;
  }
  return null;
};

type ItemValidator = (item: ItemRecord, data: ItemRecord, registerId: RegisterId, allowRedactedShortcut: boolean) => string | null;

const validateBoardReference: ItemValidator = (item, data, _registerId, allowRedactedShortcut) =>
  validateBoardReferenceData(item, data, allowRedactedShortcut);

const remainingItemValidators = new Map<unknown, ItemValidator>([
  [ITEM_TYPES.FILE, validateFileData],
  [ITEM_TYPES.BOARD, validateBoardReference],
  [ITEM_TYPES.SHORTCUT, validateBoardReference],
  [ITEM_TYPES.TODO, validateTodoData],
  [ITEM_TYPES.TABLE, validateTableData],
  [ITEM_TYPES.COLOR, (item, data) => isValidColorSwatchData(data) ? null : `Color swatch ${item.id || ''} has invalid color data.`],
  [ITEM_TYPES.COMMENT, validateCommentData],
  [ITEM_TYPES.COLUMN, validateColumnData],
  [ITEM_TYPES.DRAW, validateDrawingData],
]);

const validateItemDataInternal = (item: unknown, { nested = false, allowRedactedShortcut = false, registerId = defaultRegisterId }: ValidationOptions = {}): string | null => {
  if (!isObject(item) || !BOARD_ITEM_TYPE_SET.has(item.type) || !isObject(item.data)) return 'Item type or data is invalid.';
  const data = item.data;
  const error = validateItemPlacement(item, nested)
    ?? validateCommonData(item, data)
    ?? validatePrimaryItemData(item, data);
  if (error) return error;
  const commentError = supportsAttachedComments(item.type)
    ? validateAttachedComments(item, data, registerId, allowRedactedShortcut)
    : null;
  if (commentError) return commentError;

  const validate = remainingItemValidators.get(item.type);
  return validate ? validate(item, data, registerId, allowRedactedShortcut) : null;
};

/** Return an error string when known item fields are invalid, otherwise null. */
export const validateItemData = (item: unknown, { nested = false, allowRedactedShortcut = false }: ValidationOptions = {}) => (
  validateItemDataInternal(item, { nested, allowRedactedShortcut })
);

const validateImportedArrowTargets = (items: ItemRecord[], placements: Map<unknown, { item: ItemRecord; section: unknown }>) => {
  for (const item of items) {
    if (item.type !== ITEM_TYPES.ARROW) continue;
    for (const field of ['startId', 'endId']) {
      const target = (item.data as ItemRecord)[field];
      if (target == null) continue;
      if (!placements.has(target)) return `Arrow ${item.id} points to an unavailable item.`;
      if (placements.get(target)?.item.type === ITEM_TYPES.ARROW) {
        return `Arrow ${item.id} cannot point to another arrow.`;
      }
      if (itemSection(item) !== placements.get(target)?.section) {
        return `Arrow ${item.id} cannot connect across item sections.`;
      }
    }
  }
  return null;
};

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
  return validateImportedArrowTargets(items, placements);
};
