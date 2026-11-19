import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { validateCommentMessageContent } from '../../../shared/domain/commentContent';
import { getNoteText } from '../../../shared/domain/noteContent';
import { formatRelativeTime } from '../../lib/time';
import EmojiPicker from '../notes/EmojiPicker';
import NoteContentView from '../notes/NoteContentView';
import ReactionPillTooltip from '../items/ReactionPillTooltip';
import { ICON_SIZE } from '../../lib/uiScale';

const NoteRichEditor = lazy(() => import('../notes/NoteRichEditor'));

function keepEditorFocus(event: any) {
  event.preventDefault();
  event.stopPropagation();
}

function getInitials(name: any) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
  return (words.length > 1 ? `${words[0][0]}${words.at(-1)![0]}` : words[0]?.slice(0, 2) || '?').toUpperCase();
}

function relativeTime(value: any) {
  const timestamp = typeof value === 'string' ? Date.parse(value) : Number(value);
  return Number.isFinite(timestamp) ? formatRelativeTime(timestamp) : '';
}

export function CommentAvatar({ name }: any) {
  return (
    <span aria-hidden="true" className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-ui-2xs font-semibold" style={{ background: 'var(--mila-sidebar-icon-bg)', color: 'var(--mila-sidebar-icon-text)' }}>
      {getInitials(name)}
    </span>
  );
}

function CommentEditor({ content, pending, presentationKey, activeRecoveryScopeKey = null, onChange, onCompositionDraft = undefined, onFinish, onSubmit, onEscape, onEmptyBackspace, emptyBackspaceBehavior, autoFocus = true }: any) {
  return (
    <Suspense fallback={<div className="min-h-10 rounded border p-2 text-sm" style={{ borderColor: 'var(--mila-card-border)' }}>Loading editor…</div>}>
      <NoteRichEditor
        mode="comment"
        focusOnMount={autoFocus}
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
    </Suspense>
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
}: any) {
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);
  const [emojiAnchor, setEmojiAnchor] = useState<any>(null);
  const [emojiPickerScope, setEmojiPickerScope] = useState(null);
  const [focusRestoreRequest, setFocusRestoreRequest] = useState<any>(null);
  const currentReactionScopeRef = useRef(reactionScope);
  const mountedRef = useRef(false);
  const focusChangeRef = useRef(0);
  useLayoutEffect(() => { currentReactionScopeRef.current = reactionScope; }, [reactionScope]);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);
  useEffect(() => {
    if (!emojiPickerOpen && !focusRestoreRequest) return undefined;
    const handleUserIntent = (event: any) => {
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
    .filter((reaction: any) => typeof reaction?.emoji === 'string')
    .map((reaction: any) => ({
      emoji: reaction.emoji,
      count: Number.isSafeInteger(reaction.count) ? reaction.count
        : Array.isArray(reaction.userIds) ? reaction.userIds.length : 0,
      userIds: Array.isArray(reaction.userIds) ? reaction.userIds : [],
      selected: Array.isArray(reaction.userIds) && actorId ? reaction.userIds.includes(actorId) : false
    }))
    .filter((reaction: any) => reaction.count > 0);
  const toggleReaction = async (emoji: any) => {
    if (!canReact || pending || reactionPending || typeof onReact !== 'function') return;
    setReactionPending(true);
    setReactionError('');
    try {
      const accepted = await onReact(message, emoji);
      if (!accepted) setReactionError('The reaction was not confirmed. Try again.');
    } catch (error: any) {
      setReactionError(error?.message || 'The reaction could not be saved.');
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
      setFocusRestoreRequest((current: any) => current === focusRestoreRequest ? null : current);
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
  return (
    <article data-comment-thread-id={threadId} data-comment-message-id={message.id} className="group/comment relative flex min-w-0 items-start pb-2 pl-6 pt-4">
      <CommentAvatar name={message.authorName} />
      <div className="min-w-0 flex-1 px-4">
        <header className="mb-1 flex min-w-0 items-baseline gap-1 text-ui-2xs leading-4" style={{ color: 'var(--mila-sidebar-label)' }}>
          <span className="min-w-0 truncate font-medium text-comment-text">{message.authorName || 'Member'}</span>
          {created && <time className="shrink-0" dateTime={message.createdAt}>{created}</time>}
          {canWrite && isOwn && (editing ? (
            <button type="button" data-note-toolbar data-comment-editor-focus-trigger className="ml-auto shrink-0 rounded px-1 py-0.5 hover:bg-black/5 focus-visible:outline focus-visible:outline-2 disabled:opacity-50" onPointerDown={keepEditorFocus} onClick={onSave} disabled={pending || Boolean(validationError)}>Save</button>
          ) : (
            <button type="button" data-note-toolbar data-comment-editor-focus-trigger className="ml-auto shrink-0 rounded px-1 py-0.5 hover:bg-black/5 focus-visible:outline focus-visible:outline-2" onPointerDown={event => event.stopPropagation()} onClick={() => onEdit(message)}>Edit</button>
          ))}
        </header>
        {editing ? (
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
        )}
        {(reactions.length > 0 || canReact) && <div className={`flex flex-wrap items-center gap-1 ${reactions.length ? 'mt-1' : 'absolute right-2 top-2 opacity-0 group-hover/comment:opacity-100 focus-within:opacity-100'}`} data-note-toolbar>
          {reactions.map((reaction: any) => <ReactionPillTooltip key={reaction.emoji} userIds={reaction.userIds} count={reaction.count} actorId={actorId}>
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
            onSelect={(emoji: any) => {
              closeReactionPicker(true);
              void toggleReaction(emoji);
            }}
            onClose={(reason: any) => closeReactionPicker(reason === 'escape')} />}
        </div>}
        {reactionError && <p role="alert" className="mt-1 text-ui-2xs text-danger-text">{reactionError}</p>}
      </div>
    </article>
  );
}

export function CommentComposer({ session, authorName, pending, error, onChange, onCompositionDraft = undefined, onSubmit, onFinish, onEscape, onEmptyBackspace, emptyBackspaceBehavior, presentationKey, activeRecoveryScopeKey = null, autoFocus = true, submitLabel = 'Send' }: any) {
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
          pending={pending}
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
          <button type="button" className="absolute right-2 top-1 text-ui-sm text-comment-text disabled:opacity-50" onPointerDown={keepEditorFocus} onClick={onSubmit} disabled={pending || Boolean(validationError)}>{submitLabel}</button>
        </div>
        {visibleError && <p role="alert" className="mt-1 text-xs text-danger-text">{visibleError}</p>}
      </div>
    </div>
  );
}
