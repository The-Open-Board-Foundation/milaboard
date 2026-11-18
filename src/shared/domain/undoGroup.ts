const isObject = (value: any) => value !== null && typeof value === 'object' && !Array.isArray(value);

const isBoardId = (value: any) => typeof value === 'string' && /^[0-9A-Za-z_-]{1,128}$/.test(value);
const isMutationId = (value: any) => typeof value === 'string' && value.length > 0 && value.length <= 200
  && /^[\x21-\x7e]+$/.test(value);

/** Validate the additive grouped-history operation envelope. */
export const isValidMutationUndoGroup = (value: any) => isObject(value)
  && Object.keys(value).length === 3
  && Object.keys(value).every(key => ['type', 'targetBoardId', 'targetMutationIds'].includes(key))
  && value.type === 'mutation.undoGroup'
  && isBoardId(value.targetBoardId)
  && Array.isArray(value.targetMutationIds)
  && value.targetMutationIds.length >= 2
  && value.targetMutationIds.length <= 32
  && value.targetMutationIds.every(isMutationId)
  && new Set<any>(value.targetMutationIds).size === value.targetMutationIds.length;

export const sameMutationUndoGroup = (left: any, right: any) => isValidMutationUndoGroup(left)
  && isValidMutationUndoGroup(right)
  && left.targetBoardId === right.targetBoardId
  && left.targetMutationIds.length === right.targetMutationIds.length
  && left.targetMutationIds.every((id: any, index: any) => id === right.targetMutationIds[index]);
