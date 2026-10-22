import { lazy, Suspense } from 'react';
import { Send } from 'lucide-react';
import { validateCommentMessageContent } from '../../../shared/domain/commentContent.js';
import { getNoteText } from '../../../shared/domain/noteContent.js';
import { formatRelativeTime } from '../../lib/time.js';
import NoteContentView from '../notes/NoteContentView.jsx';

const NoteRichEditor = lazy(() => import('../notes/NoteRichEditor.jsx'));

function keepEditorFocus(event) {
  event.preventDefault();
  event.stopPropagation();
}

function getInitials(name) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
  return (words.length > 1 ? `${words[0][0]}${words.at(-1)[0]}` : words[0]?.slice(0, 2) || '?').toUpperCase();
}

function relativeTime(value) {
  const timestamp = typeof value === 'string' ? Date.parse(value) : Number(value);
  return Number.isFinite(timestamp) ? formatRelativeTime(timestamp) : '';
}

export function CommentAvatar({ name }) {
  return (
    <span aria-hidden="true" className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[9px] font-semibold" style={{ background: 'var(--mila-sidebar-icon-bg)', color: 'var(--mila-sidebar-icon-text)' }}>
      {getInitials(name)}
    </span>
  );
}

function CommentEditor({ content, pending, presentationKey, onChange, onFinish, onSubmit, onEscape, onEmptyBackspace, emptyBackspaceBehavior }) {
  return (
    <Suspense fallback={<div className="min-h-10 rounded border p-2 text-sm" style={{ borderColor: 'var(--mila-card-border)' }}>Loading editor…</div>}>
      <NoteRichEditor
        mode="comment"
        itemPresentationKey={presentationKey}
        editable={!pending}
        content={content}
        onChange={onChange}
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
  actorId,
  canWrite,
  pending,
  editing,
  content,
  error,
  presentationKey,
  onEdit,
  onChange,
  onSave,
  onEmptyBackspace,
  onEscape,
  emptyBackspaceBehavior
}) {
  const created = relativeTime(message.createdAt);
  const validationError = editing ? validateCommentMessageContent(content) : '';
  const isOwn = message.authorId === actorId;
  return (
    <article className="flex min-w-0 items-start gap-2">
      <CommentAvatar name={message.authorName} />
      <div className="min-w-0 flex-1">
        <header className="mb-1 flex min-w-0 items-baseline gap-1 text-[10px] leading-4" style={{ color: 'var(--mila-sidebar-label)' }}>
          <span className="min-w-0 truncate font-medium" style={{ color: 'var(--mila-card-text)' }}>{message.authorName || 'Member'}</span>
          {created && <time className="shrink-0" dateTime={message.createdAt}>{created}</time>}
          {canWrite && isOwn && (editing ? (
            <button type="button" data-note-toolbar className="ml-auto shrink-0 rounded px-1 py-0.5 hover:bg-black/5 focus-visible:outline focus-visible:outline-2 disabled:opacity-50" onPointerDown={keepEditorFocus} onClick={onSave} disabled={pending || Boolean(validationError)}>Save</button>
          ) : (
            <button type="button" data-note-toolbar className="ml-auto shrink-0 rounded px-1 py-0.5 hover:bg-black/5 focus-visible:outline focus-visible:outline-2" onPointerDown={keepEditorFocus} onClick={() => onEdit(message)}>Edit</button>
          ))}
        </header>
        {editing ? (
          <div className="comment-message-editor" data-note-toolbar onPointerDown={event => event.stopPropagation()}>
            <CommentEditor
              content={content}
              pending={pending}
              presentationKey={presentationKey}
              onChange={onChange}
              onFinish={onSave}
              onEscape={onEscape}
              onEmptyBackspace={onEmptyBackspace}
              emptyBackspaceBehavior={emptyBackspaceBehavior}
              onSubmit={onSave}
            />
            {(error || validationError) && <p role="alert" className="mt-1 text-xs text-red-700">{error || validationError}</p>}
          </div>
        ) : (
          <div onPointerDown={event => { if (event.target instanceof Element && event.target.closest('a')) event.stopPropagation(); }}>
            <NoteContentView data={{ content: message.content }} className="comment-message-content break-words text-[10px] leading-4" />
          </div>
        )}
      </div>
    </article>
  );
}

export function CommentComposer({ session, authorName, pending, error, onChange, onSubmit, onFinish, onEscape, onEmptyBackspace, emptyBackspaceBehavior, presentationKey }) {
  if (!session) return null;
  const validationError = validateCommentMessageContent(session.content);
  const visibleError = error || (getNoteText({ content: session.content }).trim() ? validationError : '');
  return (
    <div className="comment-composer flex min-w-0 items-start gap-2" data-note-toolbar onPointerDown={event => event.stopPropagation()}>
      <CommentAvatar name={authorName} />
      <div className="min-w-0 flex-1">
        <CommentEditor
          content={session.content}
          pending={pending}
          presentationKey={presentationKey}
          onChange={onChange}
          onFinish={onFinish}
          onEscape={onEscape}
          onEmptyBackspace={onEmptyBackspace}
          emptyBackspaceBehavior={emptyBackspaceBehavior}
          onSubmit={onSubmit}
        />
        {visibleError && <p role="alert" className="mt-1 text-xs text-red-700">{visibleError}</p>}
        <div className="mt-2 flex items-center justify-end">
          <button type="button" className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs disabled:opacity-50" style={{ background: 'var(--mila-sidebar-icon-bg)', color: 'var(--mila-sidebar-icon-text)' }} onPointerDown={keepEditorFocus} onClick={onSubmit} disabled={pending || Boolean(validationError)}>
            <Send size={13} aria-hidden="true" />Send
          </button>
        </div>
      </div>
    </div>
  );
}
