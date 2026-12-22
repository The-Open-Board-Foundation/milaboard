import type { ItemRecord } from '../cards/types';
import { ATTACHMENT_ID_PATTERN, validOptionalString } from './cardValidation';
import { isValidBoardCoverImageUrl } from './boardCover';

const validOptionalAttachmentId = (id: unknown) =>
  id == null || (typeof id === 'string' && ATTACHMENT_ID_PATTERN.test(id));

export const validateBoardReferenceData = (item: ItemRecord, data: ItemRecord, allowRedactedShortcut: boolean): string | null => {
  const id = item.id || '';
  const kind = item.type === 'board' ? 'Board' : 'Shortcut';
  if (item.type === 'shortcut'
    && !(data.targetBoardId === undefined && allowRedactedShortcut)
    && (typeof data.targetBoardId !== 'string' || !data.targetBoardId)) {
    return `Shortcut ${id} must have a target board id.`;
  }
  if (item.type === 'board' && data.isSharedShortcut !== undefined && typeof data.isSharedShortcut !== 'boolean') {
    return `Board ${id} has an invalid shortcut flag.`;
  }
  for (const field of ['label', 'color', 'icon', 'remoteUrl', 'remoteOrigin', 'sharedByName']) {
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
