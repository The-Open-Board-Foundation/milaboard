import type { ItemRecord } from '../cards/types';
import { isItemAccentColor, isNoteBackgroundColor } from './itemColor';

export const ID_PATTERN = /^[0-9A-Za-z_-]{1,128}$/;
export const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
export const isValidSyncDuplicatePrompt = (value: unknown) => isObject(value)
  && Object.keys(value).length === 3
  && Object.keys(value).every(key => ['state', 'sourceBoardId', 'sourceItemId'].includes(key))
  && (value.state === 'pending' || value.state === 'dismissed')
  && typeof value.sourceBoardId === 'string' && ID_PATTERN.test(value.sourceBoardId)
  && typeof value.sourceItemId === 'string' && ID_PATTERN.test(value.sourceItemId);
export const MAX_FILE_CARD_TITLE_LENGTH = 255;
export const ATTACHMENT_ID_PATTERN = /^att_[0-9A-Za-z_-]{16,128}$/;
export const isFinitePoint = (point: unknown): point is Record<string, unknown> => isObject(point) && Number.isFinite(point.x) && Number.isFinite(point.y);
export const validOptionalString = (data: Record<string, unknown>, field: string) => data[field] === undefined || typeof data[field] === 'string';
export const validOptionalBoolean = (data: Record<string, unknown>, field: string) => data[field] === undefined || typeof data[field] === 'boolean';
export const isPositiveDimension = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value > 0;
export const validDimension = (data: Record<string, unknown>, field: string) => data[field] === undefined || isPositiveDimension(data[field]);
export const DIMENSION_FIELDS = ['width', 'height', 'originalWidth', 'originalHeight'];
export const validAccentColor = (value: unknown) => value == null || isItemAccentColor(value);
export const validateTextCardStyle = (item: ItemRecord, data: ItemRecord, kind: string): string | null => {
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
