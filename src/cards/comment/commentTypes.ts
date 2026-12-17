import type { NoteNode } from '../../frontend/features/notes/noteTypes';
import type { CommentReplyDraftScope } from './commentReplyDraftScopes';

/** One message in a comment thread. */
export interface ThreadMessage {
  id: string;
  content: RichContent;
  authorId?: string;
  authorName?: string;
  createdAt?: string | number;
  editedAt?: string | number;
  reactions?: Record<string, string[]>;
}

/** Fields stored for a comment thread. */
export interface CommentData {
  messages?: ThreadMessage[];
  creatorId?: string;
  collapsed?: boolean;
  color?: string | null;
}

interface ReplyDraftFields extends Partial<CommentReplyDraftScope> {
  actor?: string;
  messageId?: string;
  content?: RichContent;
  storageRaw?: string | null;
  raw?: string | null;
  foreignActor?: boolean;
  volatile?: boolean;
  conflict?: boolean;
  preservedCopy?: boolean;
  copyId?: string;
  recoverySource?: ArchiveCommentDraftOrigin;
}

/** A validated reply or a storage error returned by draft recovery. */
export type ReplyDraft =
  | (ReplyDraftFields & { messageId: string; content: RichContent; invalid?: false; unavailable?: false; accepted?: false })
  | (ReplyDraftFields & { invalid: true; unavailable?: false; accepted?: false })
  | (ReplyDraftFields & { unavailable: true; invalid?: false; accepted?: false })
  | (ReplyDraftFields & { accepted: true; invalid?: false; unavailable?: false });

/** A page-only copy of a reply. */
export interface ReplyCopy {
  copyId: string;
  raw: string;
  messageId: string;
}

export interface PreservedReplyCopy extends ReplyCopy {
  scopeIdentity: string;
  actor: string;
}

/** Where a reply draft was started and how to preserve its page copy. */
export interface ReplyDraftOrigin {
  scopeIdentity: string;
  actor: string | null;
  scope: CommentReplyDraftScope;
  listDrafts?: (scope: CommentReplyDraftScope) => ReplyDraft[];
  listAllDrafts?: () => { records: ReplyDraft[] };
  preserveCopy?: (scope: CommentReplyDraftScope, content: RichContent, messageId: string) => ReplyCopy | false;
  updateCopy?: (scope: CommentReplyDraftScope, copyId: string, content: RichContent, messageId: string, raw: string) => ReplyCopy | false;
  clearCopy?: (scope: CommentReplyDraftScope, copyId: string, messageId: string, raw: string, content: RichContent) => boolean;
}

export interface CapturedReplyCopy {
  origin: ReplyDraftOrigin | null;
  copy: PreservedReplyCopy | null;
}

/** The archive entry from which a reply was recovered. */
export interface ArchiveCommentDraftOrigin {
  kind: 'archive-comment-post';
  archiveId: string;
  generation: number;
}
// The open reply or edit session of one thread.
export interface CommentSession {
  kind: string;
  sessionToken: string;
  messageId: string;
  content: RichContent;
  originalContent?: RichContent;
  recoverySource?: ArchiveCommentDraftOrigin;
}

/** The storage version observed when a reply was opened. */
export interface ObservedReplyDraft {
  scopeIdentity: string;
  messageId: string | null | undefined;
  raw: string | null | undefined;
}

/** The message currently waiting for an acknowledgement. */
export interface SubmittedComment {
  type: 'comment.post' | 'comment.edit';
  sessionToken: string;
  messageId: string;
  content: RichContent;
}

/** The saved version of a reply accepted by the server. */
export interface AcceptedReplySnapshot {
  raw: string | null | undefined;
  content: RichContent;
}
export interface ClearReplyDraftOptions {
  acceptedMessageId?: string;
  acceptedContent?: RichContent;
  discardVolatileOnly?: boolean;
  expectedMessageId?: string;
}

/** Recovery operations used by the comment card. */
export interface DraftRecoveryApi {
  actor?: string | null;
  listCommentReplyDrafts?: ReplyDraftOrigin['listDrafts'];
  listAllCommentReplyDrafts?: ReplyDraftOrigin['listAllDrafts'];
  preserveCommentReplyDraftCopy?: ReplyDraftOrigin['preserveCopy'];
  updateCommentReplyDraftCopy?: ReplyDraftOrigin['updateCopy'];
  clearCommentReplyDraftCopy?: ReplyDraftOrigin['clearCopy'];
  hasUnresolvedCommentReplyDraft?: (scope: CommentReplyDraftScope) => boolean;
  upsertCommentReplyDraft?: (scope: CommentReplyDraftScope, content: RichContent, messageId: string, expectedRaw?: string | null) => boolean;
  clearCommentReplyDraft?: (scope: CommentReplyDraftScope, expectedRaw?: string | null, options?: ClearReplyDraftOptions) => boolean;
}

/** The saved reply from which a new message ID was created. */
export interface ReplyDraftRekeySource {
  scopeIdentity: string;
  actor: string | null;
  resumedMessageId: string;
  messageId: string;
  content: RichContent;
  scope: CommentReplyDraftScope;
  raw: string | null | undefined;
  volatile: boolean;
  clear: DraftRecoveryApi['clearCommentReplyDraft'];
}

export type SavedReplyDraftState =
  | false | 'available' | 'volatile' | 'empty' | 'invalid' | 'conflict' | 'changed' | 'accepted' | 'unavailable';

// A rich text document in the editor's JSON form.
export interface RichContent {
  type?: string;
  content?: NoteNode[];
}

export type { AttachedCommentTarget as AttachedTarget } from '../../frontend/tools/toolContext';

export interface PopupCloseOptions {
  preserveReply?: boolean;
}

/** The state of the pin drag gesture. */
export interface PinGesture {
  pointerId?: number;
  startX?: number;
  startY?: number;
  moved?: boolean;
}
