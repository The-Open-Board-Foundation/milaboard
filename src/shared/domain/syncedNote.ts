import { normalizeNoteData, validateNoteContent } from './noteContent';
import { isItemAccentColor, isNoteBackgroundColor } from './itemColor';
import { MAX_ITEM_DATA_BYTES } from './limits';

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const own = (value: object, key: PropertyKey) => Object.hasOwn(value, key);
const SHARED_FIELDS = Object.freeze(['content', 'color', 'backgroundColor', 'title']);
const GROUP_ID_PATTERN = /^[0-9A-Za-z_-]{1,128}$/;

/** Return the normalized shared fields for a note, or null when its shared data is invalid. */
export const getSyncedNoteSharedData = (data: unknown, itemType = 'note') => {
  if (!isObject(data) || (own(data, 'text') && own(data, 'content'))) return null;
  const normalized = normalizeNoteData(data);
  if (!normalized) return null;
  const { content } = normalized;
  const shared: Record<string, unknown> = { content };
  if (own(data, 'color')) shared.color = data.color;
  if (own(data, 'backgroundColor')) shared.backgroundColor = data.backgroundColor;
  if (itemType === 'document' && own(data, 'title')) shared.title = data.title;
  return validateSyncedNoteSharedData(shared) ? null : shared;
};

/** Return an error string for invalid canonical synced-note data, otherwise null. */
export const validateSyncedNoteSharedData = (value: unknown) => {
  if (!isObject(value) || Object.keys(value).some(key => !SHARED_FIELDS.includes(key)) || !own(value, 'content')) {
    return 'Synced note shared data is invalid.';
  }
  const contentError = validateNoteContent(value.content);
  if (contentError) return contentError;
  if (own(value, 'color') && value.color !== null && !isItemAccentColor(value.color)) {
    return 'Synced note accent color is invalid.';
  }
  if (own(value, 'backgroundColor') && !isNoteBackgroundColor(value.backgroundColor)) {
    return 'Synced note background color is invalid.';
  }
  if (own(value, 'title') && (typeof value.title !== 'string'
      || new TextEncoder().encode(value.title).byteLength > MAX_ITEM_DATA_BYTES)) {
    return 'Synced document title is invalid.';
  }
  try {
    if (new TextEncoder().encode(JSON.stringify(value)).byteLength > MAX_ITEM_DATA_BYTES) return 'Synced note shared data is too large.';
  } catch {
    return 'Synced note shared data is invalid.';
  }
  return null;
};

/** Keep local note data and replace its shared fields with canonical group data. */
export const projectSyncedNoteData = (localData: unknown, sharedData: unknown) => {
  if (!isObject(localData) || !isObject(sharedData) || validateSyncedNoteSharedData(sharedData)) return null;
  const projected = { ...localData };
  delete projected.text;
  for (const field of SHARED_FIELDS) {
    if (own(sharedData, field)) projected[field] = sharedData[field];
    else if (field !== 'title') delete projected[field];
  }
  return projected;
};

/** Check the read-only synced-note membership metadata shape. */
export const isSyncedNoteMetadata = (value: unknown) => isObject(value)
  && Object.keys(value).length === 2
  && Object.keys(value).every((key): boolean => key === 'groupId' || key === 'revision')
  && typeof value.groupId === 'string' && GROUP_ID_PATTERN.test(value.groupId)
  && typeof value.revision === 'number' && Number.isSafeInteger(value.revision) && value.revision > 0;
