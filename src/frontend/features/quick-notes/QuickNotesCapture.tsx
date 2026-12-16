import NoteRichEditor from '../notes/OnDemandNoteRichEditor';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowLeft, FilePlus2, RefreshCw, Save, Trash2 } from 'lucide-react';
import { createNoteContent, getNoteText } from '../../../shared/domain/noteContent';
import { useTheme } from '../../hooks/useTheme';
import { NoteEditingProvider } from '../notes/NoteEditingContext';
import { useNoteEditorFocusIntent } from '../notes/useNoteEditorFocusIntent';
import { useQuickNotes } from './useQuickNotes';
import { ICON_SIZE } from '../../lib/uiScale';
import { Button } from '@the-open-board-foundation/milaboard-design/react';

const encode = (content: any) => JSON.stringify(content);
const friendlyError = (error: any) => error?.message || 'Quick Note could not be saved.';

function draftFromItem(key: number, item: any) {
  const content = item?.content || createNoteContent('');
  return {
    key,
    id: item?.id || null,
    revision: item?.revision || null,
    content,
    savedContent: encode(content),
    createdAt: item?.createdAt || null,
    updatedAt: item?.updatedAt || null
  };
}

function QuickNoteSaveAlert({ saveError, conflictRemote, onLoadConflict }: any) {
  if (!saveError && !conflictRemote) return null;
  return (
    <div role="alert" className="mt-3 rounded border p-3 text-sm" style={{ borderColor: 'var(--mila-edge)' }}>
      <p className="flex items-start gap-2"><AlertCircle size={ICON_SIZE.md} className="mt-0.5 shrink-0" />{saveError || 'A newer saved version exists. Your draft is still here.'}</p>
      {conflictRemote && !conflictRemote.unavailable && <Button type="button" onClick={onLoadConflict} className="mt-2 underline">Load saved version and discard my draft</Button>}
      {conflictRemote?.unavailable && <p className="mt-2 text-xs">The saved note is no longer available. Your draft remains open.</p>}
    </div>
  );
}

function QuickNotesList({ collection, activeId, disabled, onOpen }: any) {
  if (collection.loading && collection.items.length === 0) return <p className="p-2 text-sm opacity-70">Loading…</p>;
  if (collection.items.length === 0) return <p className="p-2 text-sm opacity-70">No saved notes yet.</p>;
  return (
    <ul className="flex max-h-[35dvh] flex-col gap-1 overflow-y-auto md:max-h-[calc(100dvh-190px)]">
      {collection.items.map((item: any) => <li key={item.id}>
        <Button type="button" onClick={() => onOpen(item)} disabled={disabled} aria-current={activeId === item.id ? 'page' : undefined}
          className="block w-full rounded px-3 py-2 text-left text-sm hover:bg-black/5 aria-[current=page]:bg-black/10 dark:hover:bg-white/10 dark:aria-[current=page]:bg-white/10">
          <span className="block truncate font-medium">{getNoteText({ content: item.content }) || 'Empty note'}</span>
          <span className="mt-1 block text-xs opacity-60">{new Date(item.updatedAt).toLocaleDateString()}</span>
        </Button>
      </li>)}
    </ul>
  );
}

const draftStatusLabel = (hasUnsaved: boolean, draft: any) => {
  if (hasUnsaved) return 'Unsaved changes';
  return draft.id ? 'Saved' : 'Draft';
};

function QuickNoteDraftEditor({ draft, editorKey, hasUnsaved, saving, deleting, onDiscard, onRemove, onSave, onChange }: any) {
  const editorHost = useRef<HTMLDivElement>(null);
  const shouldFocusOnMount = useNoteEditorFocusIntent(true, editorHost, editorKey);
  const updatedLabel = draft.updatedAt ? new Date(draft.updatedAt).toLocaleString() : 'New note';
  return <>
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <p className="text-xs opacity-60">{updatedLabel}</p>
      <div className="flex items-center gap-2">
        {hasUnsaved && <Button type="button" onClick={onDiscard} disabled={saving || deleting} className="inline-flex min-h-9 items-center gap-2 rounded border px-3 text-sm disabled:opacity-50" style={{ borderColor: 'var(--mila-edge)' }}>Discard changes</Button>}
        {draft.id && <Button type="button" onClick={onRemove} disabled={deleting || saving} className="inline-flex min-h-9 items-center gap-2 rounded border px-3 text-sm disabled:opacity-50" style={{ borderColor: 'var(--mila-edge)' }}>
          <Trash2 size={ICON_SIZE.md} /> Delete
        </Button>}
        <Button type="button" onClick={onSave} disabled={!hasUnsaved || saving || deleting} className="inline-flex min-h-9 items-center gap-2 rounded px-3 text-sm font-medium text-white disabled:opacity-45" style={{ backgroundColor: 'var(--mila-accent)' }}>
          <Save size={ICON_SIZE.md} /> {saving ? 'Saving…' : 'Save'}
        </Button>
      </div>
    </div>
    <div ref={editorHost} className="min-h-0 flex-1" onPointerDown={event => event.stopPropagation()}>
      <NoteRichEditor loading={<p className="p-3 text-sm opacity-60">Loading editor…</p>} key={editorKey} mode="note" itemPresentationKey={editorKey} editable={!deleting}
        shouldFocusOnMount={shouldFocusOnMount}
        data={{ content: draft.content }} placeholder="Write a Quick Note…" onChange={onChange} onFinish={() => true} />
    </div>
    <p className="mt-3 min-h-5 text-xs opacity-60" aria-live="polite">{draftStatusLabel(hasUnsaved, draft)}</p>
  </>;
}

function QuickNotesCaptureBody({ userId, themeMode = 'system', onStateChange, onBack }: any) {
  useTheme(themeMode, { persist: true });
  const collection = useQuickNotes(userId);
  const [draft, setDraft] = useState<any>(null);
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [conflictRemote, setConflictRemote] = useState<any>(null);
  const draftCounter = useRef(0);
  const draftRef = useRef<any>(null);
  const saveLockRef = useRef(false);

  const hasUnsaved = Boolean(draft && encode(draft.content) !== draft.savedContent);
  const hasUnsavedRef = useRef(false);
  const prepareLeave = useCallback(() => !hasUnsavedRef.current, []);
  const stateCallbackRef = useRef(onStateChange);

  useLayoutEffect(() => {
    draftRef.current = draft;
    hasUnsavedRef.current = hasUnsaved;
    stateCallbackRef.current = onStateChange;
  }, [draft, hasUnsaved, onStateChange]);

  useEffect(() => {
    onStateChange?.({ hasUnsaved, prepareLeave });
  }, [hasUnsaved, onStateChange, prepareLeave]);

  useEffect(() => () => stateCallbackRef.current?.({ hasUnsaved: false, prepareLeave: () => true }), []);

  useEffect(() => {
    if (!hasUnsaved) return undefined;
    const warn = (event: any) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasUnsaved]);

  const makeDraft: any = useCallback((item: any = null) => draftFromItem(++draftCounter.current, item), []);

  const canDiscardDraft = useCallback(() => !hasUnsavedRef.current
    || window.confirm('Discard this unsaved Quick Note draft?'), []);

  const startNew = useCallback(() => {
    if (saving || deleting) return;
    if (!canDiscardDraft()) return;
    setSaveError('');
    setConflictRemote(null);
    setDraft(makeDraft());
  }, [canDiscardDraft, deleting, makeDraft, saving]);

  const openItem = useCallback((item: any) => {
    if (saving || deleting) return;
    if (!canDiscardDraft()) return;
    setSaveError('');
    setConflictRemote(null);
    setDraft(makeDraft(item));
  }, [canDiscardDraft, deleting, makeDraft, saving]);

  const handleChange = useCallback((content: any, _height?: number, reason?: 'document' | 'measure') => {
    if (reason === 'measure') return;
    setDraft((current: any) => current ? { ...current, content } : current);
    setSaveError('');
    setConflictRemote(null);
  }, []);

  const handleMutationError = useCallback(async (error: any, submittedKey: any, conflictId: any) => {
    if (error?.name === 'AbortError') return;
    const isCurrentDraft = () => draftRef.current?.key === submittedKey;
    if (isCurrentDraft()) setSaveError(friendlyError(error));
    if (error?.status !== 409 || !conflictId) return;
    try {
      const remote = await collection.get(conflictId);
      if (isCurrentDraft()) setConflictRemote(remote);
    } catch {
      if (isCurrentDraft()) setConflictRemote({ unavailable: true });
    }
  }, [collection]);

  const save = useCallback(async () => {
    const current: any = draftRef.current;
    if (!current || !hasUnsavedRef.current || saveLockRef.current) return;
    const submittedContent = current.content;
    const submittedKey = current.key;
    saveLockRef.current = true;
    setSaving(true);
    setSaveError('');
    setConflictRemote(null);
    try {
      const item = current.id
        ? await collection.update(current.id, current.revision, submittedContent)
        : await collection.create(submittedContent, submittedKey);
      setDraft((latest: any) => latest?.key === submittedKey
        ? { ...latest, id: item.id, revision: item.revision, savedContent: encode(item.content),
          createdAt: item.createdAt, updatedAt: item.updatedAt }
        : latest);
    } catch (error: any) {
      await handleMutationError(error, submittedKey, current.id);
    } finally {
      saveLockRef.current = false;
      setSaving(false);
    }
  }, [collection, handleMutationError]);

  const loadConflictVersion = useCallback(() => {
    if (!conflictRemote || conflictRemote.unavailable || !canDiscardDraft()) return;
    setDraft(makeDraft(conflictRemote));
    setConflictRemote(null);
    setSaveError('');
  }, [canDiscardDraft, conflictRemote, makeDraft]);

  const remove = useCallback(async () => {
    const current: any = draftRef.current;
    if (!current?.id || deleting) return;
    const submittedKey = current.key;
    if (!window.confirm(hasUnsavedRef.current
      ? 'Delete this Quick Note and discard its unsaved edits?'
      : 'Delete this Quick Note?')) return;
    setDeleting(true);
    setSaveError('');
    try {
      await collection.remove(current.id, current.revision);
      if (draftRef.current?.key === submittedKey) {
        setDraft(null);
        setConflictRemote(null);
      }
    } catch (error: any) {
      await handleMutationError(error, submittedKey, current.id);
    } finally {
      setDeleting(false);
    }
  }, [collection, deleting, handleMutationError]);

  const goBack = useCallback(() => {
    if (!prepareLeave()) {
      setSaveError('Save or discard your unsaved draft before leaving Quick Notes.');
      return;
    }
    onBack?.();
  }, [onBack, prepareLeave]);

  const discardDraft = useCallback(() => {
    const current: any = draftRef.current;
    if (!current || !hasUnsavedRef.current || !window.confirm('Discard these unsaved changes?')) return;
    setSaveError('');
    setConflictRemote(null);
    if (!current.id) setDraft(null);
    else setDraft({ ...current, key: ++draftCounter.current, content: JSON.parse(current.savedContent) });
  }, []);

  const busy = saving || deleting;
  const editorKey = useMemo(() => draft ? JSON.stringify([`quick-note:${userId}`, draft.key]) : '', [draft, userId]);

  return (
    <main className="mx-auto flex min-h-[100dvh] w-full max-w-5xl flex-col gap-4 p-4 sm:p-6" style={{ color: 'var(--mila-text-primary)' }}>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Button type="button" onClick={goBack} className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded border px-3 text-sm hover:bg-black/5 dark:hover:bg-white/10" style={{ borderColor: 'var(--mila-edge)' }}>
            <ArrowLeft size={ICON_SIZE.md} aria-hidden="true" /> Boards
          </Button>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-semibold">Quick Notes</h1>
            <p className="text-xs opacity-70">Private to your account</p>
          </div>
        </div>
          <Button type="button" onClick={startNew} disabled={busy} className="inline-flex min-h-10 items-center gap-2 rounded px-3 text-sm font-medium text-white disabled:opacity-50" style={{ backgroundColor: 'var(--mila-accent)' }}>
          <FilePlus2 size={ICON_SIZE.md} aria-hidden="true" /> New note
        </Button>
      </header>

      {collection.error && <div role="alert" className="rounded border p-3 text-sm" style={{ borderColor: 'var(--mila-edge)' }}>
        <p>{collection.error}</p><Button type="button" onClick={collection.refresh} className="mt-2 underline">Retry list</Button>
      </div>}

      <div className="grid min-h-0 flex-1 gap-4 md:grid-cols-[minmax(180px,240px)_minmax(0,1fr)]">
        <section aria-label="Quick Notes list" className="min-w-0 rounded border p-3" style={{ borderColor: 'var(--mila-edge)', backgroundColor: 'var(--mila-surface)' }}>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">Your notes <span className="font-normal opacity-60">({collection.totalCount})</span></h2>
            <Button type="button" onClick={collection.refresh} disabled={busy || collection.loading} aria-label="Refresh Quick Notes" title="Refresh" className="rounded p-2 hover:bg-black/5 disabled:opacity-50 dark:hover:bg-white/10"><RefreshCw size={ICON_SIZE.md} /></Button>
          </div>
          <QuickNotesList collection={collection} activeId={draft?.id} disabled={busy} onOpen={openItem} />
          {collection.nextCursor && <Button type="button" onClick={collection.loadMore} disabled={collection.loadingMore || busy} className="mt-2 w-full rounded border px-3 py-2 text-xs disabled:opacity-50" style={{ borderColor: 'var(--mila-edge)' }}>
            {collection.loadingMore ? 'Loading…' : 'Load more'}
          </Button>}
        </section>

        <section aria-label="Quick Note editor" className="flex min-h-[45dvh] min-w-0 flex-col rounded border p-3 sm:p-5" style={{ borderColor: 'var(--mila-edge)', backgroundColor: 'var(--mila-surface)' }}>
          {draft ? (
            <QuickNoteDraftEditor
              draft={draft}
              editorKey={editorKey}
              hasUnsaved={hasUnsaved}
              saving={saving}
              deleting={deleting}
              onDiscard={discardDraft}
              onRemove={remove}
              onSave={save}
              onChange={handleChange}
            />
          ) : <div className="m-auto max-w-sm text-center">
            <h2 className="text-lg font-semibold">Capture a note</h2>
            <p className="mt-2 text-sm opacity-70">Your Quick Notes are private to your account. Save one to keep it here.</p>
              <Button type="button" onClick={startNew} disabled={busy} className="mt-4 inline-flex min-h-10 items-center gap-2 rounded px-4 text-sm font-medium text-white disabled:opacity-50" style={{ backgroundColor: 'var(--mila-accent)' }}>
              <FilePlus2 size={ICON_SIZE.md} /> New note
            </Button>
          </div>}
          <QuickNoteSaveAlert saveError={saveError} conflictRemote={conflictRemote} onLoadConflict={loadConflictVersion} />
        </section>
      </div>
    </main>
  );
}

export default function QuickNotesCapture(props: any) {
  return <NoteEditingProvider><QuickNotesCaptureBody {...props} /></NoteEditingProvider>;
}
