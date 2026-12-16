import { createContext } from 'react';
import type { Editor } from '@tiptap/core';

export interface EditorRegistrationOptions {
  mode?: string;
  itemPresentationKey?: string | null;
  activeRecoveryScopeKey?: string | null;
  onSetTitle?: ((title: string) => void) | null;
  titleVisible?: boolean;
  onFinish?: (() => unknown) | null;
  onSetDueDate?: ((anchor?: HTMLElement) => void) | null;
  onAssignTask?: (() => void) | null;
  onIndentTask?: (() => void) | null;
  onOutdentTask?: (() => void) | null;
  activate?: boolean;
}

export interface CommentRecoverySessionOptions {
  canWrite?: boolean;
  boardScope?: string | null;
  onScopeExitGuard?: (() => unknown) | null;
}

/** Which editor is active and how to finish editing it. */
export interface NoteEditingValue {
  activeEditor: Editor | null;
  activeEditorMode: string;
  commentRecoveryEditorScopeKeys: (string | null)[];
  commentRecoveryScopeKeys: (string | null)[];
  commentRecoverySessionScopes: { scopeKey: string | null; canWrite: boolean }[];
  hasUnscopedCommentEditor: boolean;
  activeEditorActions: {
    onSetTitle: ((title: string) => void) | null;
    titleVisible: boolean;
    onSetDueDate: ((anchor?: HTMLElement) => void) | null;
    onAssignTask: (() => void) | null;
    onIndentTask: (() => void) | null;
    onOutdentTask: (() => void) | null;
    itemPresentationKey: string | null;
    activeRecoveryScopeKey: string | null;
  };
  finishActiveEditor: (scope?: string | null) => Promise<boolean>;
  trackEditorFinish: (editor: Editor | null, result: unknown, scope?: string | null) => boolean | Promise<boolean>;
  registerEditor: (editor: Editor | object | null, options?: EditorRegistrationOptions) => void;
  unregisterEditor: (editor: Editor | object | null) => void;
  registerCommentRecoverySession: (scopeKey: unknown, token: unknown, options?: CommentRecoverySessionOptions) => () => void;
  isCommentRecoveryScopeComposing: (scopeKey?: unknown) => boolean;
}

export const NoteEditingContext = createContext<NoteEditingValue | null>(null);
