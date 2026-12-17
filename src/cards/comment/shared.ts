import { boundedLabel } from '../../shared/domain/searchFields';
import { isValidCommentCreatorId, validateCommentMessages, getCommentText } from '../../shared/domain/commentContent';
import { validOptionalBoolean, validAccentColor } from '../../shared/domain/cardValidation';
import { COMMENT_COLLAPSED_DIMENSIONS } from '../../shared/domain/cardDimensions';
import type { ItemRecord, SharedCardDefinition } from '../../shared/cards/types';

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
  searchLabel: data => boundedLabel(getCommentText(data)) || 'Comment',
  searchParts: data => [data.label, data.title, data.text, getCommentText(data)],
  indexText: data => getCommentText(data),
  type: 'comment',
  surface: 'comment',
  dragShadow: true,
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

declare module '../../shared/cards/types' {
  interface CardModules { comment: typeof card }
}

export default card;
