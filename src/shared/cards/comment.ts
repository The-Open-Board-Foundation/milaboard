import { isValidCommentCreatorId, validateCommentMessages } from '../domain/commentContent';
import { validOptionalBoolean, validAccentColor } from '../domain/cardValidation';
import { COMMENT_COLLAPSED_DIMENSIONS } from '../domain/cardDimensions';
import type { ItemRecord, SharedCardDefinition } from './types';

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

const card = {
  type: 'comment',
  order: 40,
  domainOrder: 50,
  capabilities: { unsorted: true },
  validateData: validateCommentData,
  geometry: {
    defaults: Object.freeze({ width: 338, height: 68 }),
    measure: data => data.collapsed === true ? { ...COMMENT_COLLAPSED_DIMENSIONS } : null
  },
  toolbar: [
    { id: 'comment', section: 'cards', order: 70 }
  ]
} as const satisfies SharedCardDefinition;

declare module './types' {
  interface CardModules { comment: typeof card }
}

export default card;
