import {
  claimOwnerPreviewFeedbackWriter,
  inspectOwnerPreviewFeedbackSlot,
  isOwnerPreviewFeedbackLeaseCurrent,
  persistOwnerPreviewFeedbackSnapshot,
  prepareOwnerPreviewFeedbackWriter,
  subscribeOwnerPreviewFeedbackCoordination
} from './ownerPreviewFeedbackCoordination';

const replyInput = (input: any) => ({ ...input, kind: 'reply' });

export const prepareOwnerPreviewReplyWriter = (input: any) => prepareOwnerPreviewFeedbackWriter(replyInput(input));
export const inspectOwnerPreviewReplySlot = (input: any) => inspectOwnerPreviewFeedbackSlot(replyInput(input));
export const claimOwnerPreviewReplyWriter = (input: any) => claimOwnerPreviewFeedbackWriter(replyInput(input));
export const persistOwnerPreviewReplySnapshot = (input: any, lease: any) =>
  persistOwnerPreviewFeedbackSnapshot(replyInput(input), lease);
export const isOwnerPreviewReplyLeaseCurrent = (lease: any) => isOwnerPreviewFeedbackLeaseCurrent(lease);
export const subscribeOwnerPreviewReplyCoordination = (listener: any) => subscribeOwnerPreviewFeedbackCoordination(listener);
