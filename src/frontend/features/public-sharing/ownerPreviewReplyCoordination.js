import {
  claimOwnerPreviewFeedbackWriter,
  inspectOwnerPreviewFeedbackSlot,
  isOwnerPreviewFeedbackLeaseCurrent,
  persistOwnerPreviewFeedbackSnapshot,
  prepareOwnerPreviewFeedbackWriter,
  subscribeOwnerPreviewFeedbackCoordination
} from './ownerPreviewFeedbackCoordination.js';

const replyInput = input => ({ ...input, kind: 'reply' });

export const prepareOwnerPreviewReplyWriter = input => prepareOwnerPreviewFeedbackWriter(replyInput(input));
export const inspectOwnerPreviewReplySlot = input => inspectOwnerPreviewFeedbackSlot(replyInput(input));
export const claimOwnerPreviewReplyWriter = input => claimOwnerPreviewFeedbackWriter(replyInput(input));
export const persistOwnerPreviewReplySnapshot = (input, lease) =>
  persistOwnerPreviewFeedbackSnapshot(replyInput(input), lease);
export const isOwnerPreviewReplyLeaseCurrent = lease => isOwnerPreviewFeedbackLeaseCurrent(lease);
export const subscribeOwnerPreviewReplyCoordination = listener => subscribeOwnerPreviewFeedbackCoordination(listener);
