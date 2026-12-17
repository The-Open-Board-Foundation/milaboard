import NoteRichEditor from '../../frontend/features/notes/OnDemandNoteRichEditor';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type SyntheticEvent } from 'react';
import { Plus } from 'lucide-react';
import { validateCommentMessageContent } from '../../shared/domain/commentContent';
import { getNoteText } from '../../shared/domain/noteContent';
import { formatRelativeTime } from '../../frontend/lib/time';
import EmojiPicker from '../../frontend/features/notes/LazyEmojiPicker';
import NoteContentView from '../../frontend/features/notes/NoteContentView';
import ReactionPillTooltip from '../../frontend/features/items/ReactionPillTooltip';
import { ICON_SIZE } from '../../frontend/lib/uiScale';
import { errorMessage } from '../table/tableTypes';
import type { RichContent, ThreadMessage } from './commentTypes';
import { Avatar, Button, Spinner } from '@the-open-board-foundation/milaboard-design/react';

/** Props shared by the message editor and the composer editor. */
interface EditorBehavior {
  presentationKey?: string;
  activeRecoveryScopeKey?: string | null;
  onChange?: (content: RichContent) => void;
  onEscape?: () => void;
  onEmptyBackspace?: () => boolean | void;
  emptyBackspaceBehavior?: 'native-caption' | 'native-comment';
}

interface CommentEditorProps extends EditorBehavior {
  content?: RichContent;
  pending?: boolean;
  onCompositionDraft?: (snapshot: { content: object; domText: string }) => boolean;
  onFinish?: () => void;
  onSubmit?: (event?: SyntheticEvent) => unknown;
  autoFocus?: boolean;
}

/** A reaction as saved. The saved shape is checked before it is shown. */
interface StoredReaction {
  emoji?: unknown;
  count?: unknown;
  userIds?: string[];
}

/** A reaction as shown on a message, with the count worked out. */
interface MessageReaction {
  emoji: string;
  count: number;
  userIds: string[];
  selected: boolean;
}

interface CommentMessageProps extends EditorBehavior {
  message: ThreadMessage;
  threadId: string;
  actorId?: string | null;
  canWrite?: boolean;
  pending?: boolean;
  editing?: boolean;
  content: RichContent;
  error?: string;
  onEdit?: (message: ThreadMessage) => unknown;
  canReact?: boolean;
  reactionScope?: string;
  onReact?: (message: ThreadMessage, emoji: string) => Promise<boolean> | boolean | void;
  onSave?: () => void;
}

interface FocusRestoreRequest {
  trigger: HTMLElement & { disabled?: boolean };
  scope: string | null | undefined;
  focusVersion: number;
}

interface CommentComposerProps extends EditorBehavior {
  session: { content?: RichContent } | null;
  authorName?: string;
  pending?: boolean;
  editDraftWhilePending?: boolean;
  error?: string;
  onCompositionDraft?: (snapshot: { content: object; domText: string }) => boolean;
  onSubmit?: (event?: SyntheticEvent) => unknown;
  onFinish?: () => void;
  autoFocus?: boolean;
  submitLabel?: string;
}

function keepEditorFocus(event: SyntheticEvent) {
  event.preventDefault();
  event.stopPropagation();
}

function getInitials(name: unknown) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
  return (words.length > 1 ? `${words[0][0]}${words.at(-1)![0]}` : words[0]?.slice(0, 2) || '?').toUpperCase();
}

function relativeTime(value: unknown) {
  const timestamp = typeof value === 'string' ? Date.parse(value) : Number(value);
  return Number.isFinite(timestamp) ? formatRelativeTime(timestamp) : '';
}

export function CommentAvatar({ name }: { name?: string }) {
  return <Avatar name={getInitials(name)} size="sm" alt="" className="h-6 w-6 shrink-0 text-ui-2xs font-semibold" />;
}

function CommentEditor({ content, pending, presentationKey, activeRecoveryScopeKey = null, onChange, onCompositionDraft = undefined, onFinish, onSubmit, onEscape, onEmptyBackspace, emptyBackspaceBehavior, autoFocus = true }: CommentEditorProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const allowFocusRef = useRef(true);
  const shouldFocusOnMount = useCallback(() => allowFocusRef.current, []);
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host || !autoFocus) return;
    const doc = host.ownerDocument;
    const cancelFocus = (event: Event) => {
      if (event.target instanceof Node && !host.contains(event.target)) allowFocusRef.current = false;
    };
    doc.addEventListener('pointerdown', cancelFocus, true);
    doc.addEventListener('focusin', cancelFocus, true);
    return () => {
      doc.removeEventListener('pointerdown', cancelFocus, true);
      doc.removeEventListener('focusin', cancelFocus, true);
    };
  }, [autoFocus]);
  return (
    <div ref={hostRef}>
      <NoteRichEditor loading={<div className="flex min-h-10 items-center gap-2 rounded border p-2 text-sm" style={{ borderColor: 'var(--mila-card-border)' }}><Spinner size="sm" />Loading editor…</div>}
          mode="comment"
          focusOnMount={autoFocus}
          shouldFocusOnMount={shouldFocusOnMount}
          itemPresentationKey={presentationKey}
          activeRecoveryScopeKey={activeRecoveryScopeKey}
          editable={!pending}
          content={content}
          onChange={onChange}
          onCompositionDraft={onCompositionDraft}
          onSubmit={onSubmit}
          onFinish={onFinish}
          onEscape={onEscape}
          onEmptyBackspace={onEmptyBackspace}
          emptyBackspaceBehavior={emptyBackspaceBehavior}
        />
    </div>
  );
}

export function CommentMessage({
  message,
  threadId,
  actorId,
  canWrite,
  pending,
  editing,
  activeRecoveryScopeKey = null,
  content,
  error,
  presentationKey,
  onEdit,
  canReact,
  reactionScope,
  onReact,
  onChange,
  onSave,
  onEmptyBackspace,
  onEscape,
  emptyBackspaceBehavior
}: CommentMessageProps) {
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);
  const [emojiAnchor, setEmojiAnchor] = useState<(HTMLElement & { disabled?: boolean }) | null>(null);
  const [emojiPickerScope, setEmojiPickerScope] = useState<string | null | undefined>(null);
  const [focusRestoreRequest, setFocusRestoreRequest] = useState<FocusRestoreRequest | null>(null);
  const currentReactionScopeRef = useRef<string | null | undefined>(reactionScope);
  const mountedRef = useRef(false);
  const focusChangeRef = useRef(0);
  useLayoutEffect(() => { currentReactionScopeRef.current = reactionScope; }, [reactionScope]);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);
  useEffect(() => {
    if (!emojiPickerOpen && !focusRestoreRequest) return undefined;
    const handleUserIntent = (event: Event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('[role="dialog"][aria-label="Add a reaction"]')) return;
      focusChangeRef.current += 1;
    };
    document.addEventListener('focusin', handleUserIntent, true);
    document.addEventListener('pointerdown', handleUserIntent, true);
    document.addEventListener('keydown', handleUserIntent, true);
    return () => {
      document.removeEventListener('focusin', handleUserIntent, true);
      document.removeEventListener('pointerdown', handleUserIntent, true);
      document.removeEventListener('keydown', handleUserIntent, true);
    };
  }, [emojiPickerOpen, focusRestoreRequest]);
  const [reactionPending, setReactionPending] = useState(false);
  const [reactionError, setReactionError] = useState('');
  const created = relativeTime(message.createdAt);
  const validationError = editing ? validateCommentMessageContent(content) : '';
  const isOwn = message.authorId === actorId;
  const reactions = (Array.isArray(message.reactions) ? message.reactions : [])
    .filter((reaction: StoredReaction) => typeof reaction?.emoji === 'string')
    .map((reaction: StoredReaction): MessageReaction => ({
      emoji: String(reaction.emoji),
      count: typeof reaction.count === 'number' && Number.isSafeInteger(reaction.count) ? reaction.count
        : Array.isArray(reaction.userIds) ? reaction.userIds.length : 0,
      userIds: Array.isArray(reaction.userIds) ? reaction.userIds : [],
      selected: Array.isArray(reaction.userIds) && actorId ? reaction.userIds.includes(actorId) : false
    }))
    .filter((reaction: MessageReaction) => reaction.count > 0);
  const toggleReaction = async (emoji: string) => {
    if (!canReact || pending || reactionPending || typeof onReact !== 'function') return;
    setReactionPending(true);
    setReactionError('');
    try {
      const accepted = await onReact(message, emoji);
      if (!accepted) setReactionError('The reaction was not confirmed. Try again.');
    } catch (error) {
      setReactionError(errorMessage(error, 'The reaction could not be saved.'));
    } finally {
      setReactionPending(false);
    }
  };
  useEffect(() => {
    if (!focusRestoreRequest || pending || reactionPending) return undefined;
    const frame = requestAnimationFrame(() => {
      const { trigger, scope, focusVersion } = focusRestoreRequest;
      const activeElement = document.activeElement;
      const focusIsUnclaimed = activeElement === document.body || activeElement === document.documentElement || activeElement === trigger;
      if (focusVersion === focusChangeRef.current && focusIsUnclaimed && trigger?.isConnected
          && !trigger.disabled && scope === currentReactionScopeRef.current && mountedRef.current) trigger.focus();
      setFocusRestoreRequest((current: FocusRestoreRequest | null) => current === focusRestoreRequest ? null : current);
    });
    return () => cancelAnimationFrame(frame);
  }, [focusRestoreRequest, pending, reactionPending, reactionScope]);
  const closeReactionPicker = (restoreFocus = false) => {
    const trigger = emojiAnchor;
    const openedInScope = emojiPickerScope;
    setEmojiPickerOpen(false);
    setEmojiAnchor(null);
    setEmojiPickerScope(null);
    if (restoreFocus && trigger) setFocusRestoreRequest({
      trigger,
      scope: openedInScope,
      focusVersion: focusChangeRef.current
    });
  };
  const renderMessageContent = () => (
    editing ? (
          <div className="comment-message-editor" data-note-toolbar onPointerDown={event => event.stopPropagation()}>
            <CommentEditor
              content={content}
              pending={pending}
              presentationKey={presentationKey}
              activeRecoveryScopeKey={activeRecoveryScopeKey}
              onChange={onChange}
              onFinish={onSave}
              onEscape={onEscape}
              onEmptyBackspace={onEmptyBackspace}
              emptyBackspaceBehavior={emptyBackspaceBehavior}
              onSubmit={onSave}
            />
            {(error || validationError) && <p role="alert" className="mt-1 text-xs text-danger-text">{error || validationError}</p>}
          </div>
        ) : (
          <div onPointerDown={event => { if (event.target instanceof Element && event.target.closest('a')) event.stopPropagation(); }}>
            <NoteContentView data={{ content: message.content }} className="comment-message-content break-words text-ui-sm leading-5" />
          </div>
        )
  );

  const renderReactions = () => (
    (reactions.length > 0 || canReact) && <div className={`flex flex-wrap items-center gap-1 ${reactions.length ? 'mt-1' : 'absolute right-2 top-2 opacity-0 group-hover/comment:opacity-100 focus-within:opacity-100'}`} data-note-toolbar>
          {reactions.map((reaction: MessageReaction) => <ReactionPillTooltip key={reaction.emoji} userIds={reaction.userIds} count={reaction.count} actorId={actorId}>
            <button type="button"
            className="inline-flex min-h-5 items-center gap-1 rounded-full border px-1.5 text-ui-2xs disabled:opacity-60"
            style={{ borderColor: 'var(--mila-card-border)', background: reaction.selected ? 'var(--mila-sidebar-icon-bg)' : 'transparent', color: 'var(--mila-card-text)' }}
            aria-label={`${reaction.emoji} ${reaction.count} reaction${reaction.count === 1 ? '' : 's'}`}
            aria-pressed={reaction.selected}
            disabled={!canReact || pending || reactionPending} onPointerDown={event => event.stopPropagation()}
            onClick={() => { void toggleReaction(reaction.emoji); }}>
            <span aria-hidden="true">{reaction.emoji}</span><span>{reaction.count}</span>
            </button>
          </ReactionPillTooltip>)}
          {canReact && <button type="button" aria-label="Add a reaction"
            aria-expanded={emojiPickerOpen} className="inline-flex h-5 w-5 items-center justify-center rounded-full border text-ui-2xs hover:bg-black/5 disabled:opacity-50"
            style={{ borderColor: 'var(--mila-card-border)', color: 'var(--mila-sidebar-label)' }}
            disabled={pending || reactionPending} onPointerDown={event => event.stopPropagation()}
            onClick={event => {
              if (emojiPickerOpen && emojiPickerScope === reactionScope) closeReactionPicker();
              else {
                setEmojiAnchor(event.currentTarget);
                setEmojiPickerScope(reactionScope);
                setEmojiPickerOpen(true);
              }
            }}><Plus size={ICON_SIZE.sm} aria-hidden="true" /></button>}
          {emojiPickerOpen && canReact && emojiAnchor && emojiPickerScope === reactionScope && <EmojiPicker anchor={emojiAnchor} selectedIcon={null}
            ariaLabel="Add a reaction" storagePrefix="mila:comment-reaction-emoji" variant="compact"
            onSelect={(emoji: string) => {
              closeReactionPicker(true);
              void toggleReaction(emoji);
            }}
            onClose={(reason?: string) => closeReactionPicker(reason === 'escape')} />}
        </div>
  );

  return (
    <article data-comment-thread-id={threadId} data-comment-message-id={message.id} className="group/comment relative flex min-w-0 items-start pr-4">
      <div className="shrink-0 px-6 py-4"><CommentAvatar name={message.authorName} /></div>
      <div className="min-w-0 flex-1 pb-[7px] pt-[17px]">
        <header className="flex min-w-0 items-baseline gap-1 text-ui-2xs leading-[18px]" style={{ color: 'var(--mila-sidebar-label)' }}>
          <span className="min-w-0 truncate text-ui-sm font-semibold text-comment-text">{message.authorName || 'Member'}</span>
          {created && <time className="shrink-0" dateTime={typeof message.createdAt === 'string' ? message.createdAt : undefined}>{created}</time>}
          {canWrite && isOwn && (editing ? (
            <Button type="button" variant="ghost" size="small" data-note-toolbar data-comment-editor-focus-trigger className="ml-auto shrink-0 rounded px-1 py-0.5 hover:bg-black/5 focus-visible:outline focus-visible:outline-2 disabled:opacity-50" onPointerDown={keepEditorFocus} onClick={onSave} disabled={pending || Boolean(validationError)}>Save</Button>
          ) : (
            <Button type="button" variant="ghost" size="small" data-note-toolbar data-comment-editor-focus-trigger className="ml-auto shrink-0 rounded px-1 py-0.5 opacity-0 transition-opacity hover:bg-black/5 focus-visible:opacity-100 focus-visible:outline focus-visible:outline-2 group-hover/comment:opacity-100" onPointerDown={event => event.stopPropagation()} onClick={() => onEdit?.(message)}>Edit</Button>
          ))}
        </header>
        {renderMessageContent()}
        {renderReactions()}
        {reactionError && <p role="alert" className="mt-1 text-ui-2xs text-danger-text">{reactionError}</p>}
      </div>
    </article>
  );
}

export function CommentComposer({ session, authorName, pending, editDraftWhilePending = false, error, onChange, onCompositionDraft = undefined, onSubmit, onFinish, onEscape, onEmptyBackspace, emptyBackspaceBehavior, presentationKey, activeRecoveryScopeKey = null, autoFocus = true, submitLabel = 'Send' }: CommentComposerProps) {
  if (!session) return null;
  const validationError = validateCommentMessageContent(session.content);
  const visibleError = error || (getNoteText({ content: session.content }).trim() ? validationError : '');
  return (
    <div className="comment-composer flex min-w-0 items-start gap-2" data-note-toolbar onPointerDown={event => event.stopPropagation()}>
      <CommentAvatar name={authorName} />
      <div className="min-w-0 flex-1">
        <div className="relative flex flex-col rounded-ui-sm bg-comment-input py-1 pl-2.5 pr-12.5 leading-5">
          <CommentEditor
          content={session.content}
          pending={pending && !editDraftWhilePending}
          presentationKey={presentationKey}
          activeRecoveryScopeKey={activeRecoveryScopeKey}
          onChange={onChange}
          onCompositionDraft={onCompositionDraft}
          onFinish={onFinish}
          onEscape={onEscape}
          onEmptyBackspace={onEmptyBackspace}
          emptyBackspaceBehavior={emptyBackspaceBehavior}
          autoFocus={autoFocus}
          onSubmit={onSubmit}
          />
          <Button type="button" variant="ghost" size="small" className="absolute right-2 top-1 text-ui-sm text-comment-text disabled:opacity-50" onPointerDown={keepEditorFocus} onClick={onSubmit} disabled={pending || Boolean(validationError)}>{submitLabel}</Button>
        </div>
        {visibleError && <p role="alert" className="mt-1 text-xs text-danger-text">{visibleError}</p>}
      </div>
    </div>
  );
}
