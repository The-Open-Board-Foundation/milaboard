import { Banner, Button } from '@the-open-board-foundation/milaboard-design/react';
import { useEffect, useId, useState } from 'react';
import { deleteRecoveryArchive, listRecoveryArchives, recoveryArchiveMatches, recoveryArchiveSync } from '../features/boards/recoveryArchive';
import { parseRecoveryEnvelope } from '../features/boards/recovery';
import { MAX_BOARD_REQUEST_BYTES } from '../../shared/domain/limits';
import { getItemSearchText } from '../../shared/domain/itemText';
import { getNoteText } from '../../shared/domain/noteContent';
import { getTodoTaskText } from '../../shared/domain/todoContent';
import { getDocumentText } from '../../shared/domain/documentContent';
import { api } from '../lib/api';
import { applyRecoveredDocumentContent, applyRecoveredNewNote, applyRecoveredNoteContent, applyRecoveredTodoTaskContent, canApplyRecoveredDocument, canApplyRecoveredNewNote, canApplyRecoveredNote, canApplyRecoveredTodoTask, findRecoverableNoteChanges, restoreBlockReason } from '../features/boards/recoveryNoteRestore';
import { planArchivedCommentReplyDraft } from '../features/boards/recoveryCommentDraft';
import { useEditorDraftRecovery, validCommentReplyDraftOrigin } from '../features/notes/editorDraftRecovery';
import { boardPathFor } from '../../shared/api/routes';

const MAX_INSPECTED_TEXT_CHARS = 100_000;
const MAX_INSPECTED_ITEMS = 5_000;
const MAX_INSPECTED_BOARDS = 50;

const arrayOrEmpty = (value: any) => (Array.isArray(value) ? value : []);
const inspectionLimitReached = (state: any) => state.items >= MAX_INSPECTED_ITEMS || state.chars >= MAX_INSPECTED_TEXT_CHARS;

const getItemTextParts = (item: any, data: any, state: any) => {
  const tasks = arrayOrEmpty(data.tasks);
  const taskLimit = Math.max(0, MAX_INSPECTED_ITEMS - state.items);
  const safeData = { ...data, cards: undefined, attachedComments: undefined, tasks: tasks.slice(0, taskLimit) };
  if (safeData.tasks.length < tasks.length) state.truncated = true;
  state.items += safeData.tasks.length;
  const text = getItemSearchText({ ...item, data: safeData });
  const labels = arrayOrEmpty(data.labels).filter((value: any): boolean => typeof value === 'string').join(', ');
  const fileName = item.type === 'file' ? [data.name, data.filename].find(value => typeof value === 'string' && value.trim()) : '';
  return [text, labels ? `Label IDs: ${labels}` : '', fileName || ''].filter(Boolean);
};

const appendItemText = (item: any, output: any, state: any, depth = 0) => {
  if (!item) return;
  if (depth > 64 || inspectionLimitReached(state)) {
    state.truncated = true;
    return;
  }
  state.items += 1;
  const data = item.data || {};
  const cards = arrayOrEmpty(data.cards);
  const attachedComments = arrayOrEmpty(data.attachedComments);
  const parts = getItemTextParts(item, data, state);
  let firstPart = output.length === 0;
  for (const part of parts) {
    const remaining = MAX_INSPECTED_TEXT_CHARS - state.chars;
    const separator = firstPart ? '' : '\n\n';
    const available = Math.max(0, remaining - separator.length);
    if (available <= 0) { state.truncated = true; break; }
    const bounded = part.slice(0, available);
    output.push(`${separator}${bounded}`);
    state.chars += separator.length + bounded.length;
    firstPart = false;
    if (bounded.length < part.length) state.truncated = true;
  }
  const children = item.type === 'column' ? [...cards, ...attachedComments] : attachedComments;
  for (const child of children) {
    if (state.truncated || inspectionLimitReached(state)) {
      state.truncated = true;
      break;
    }
    appendItemText(child, output, state, depth + 1);
  }
};

const inspectArchive = (record: any) => {
  if (typeof record?.raw !== 'string' || new TextEncoder().encode(record.raw).byteLength > MAX_BOARD_REQUEST_BYTES) {
    return { error: 'This archive is too large to inspect here. Download a copy to review it.' };
  }
  const parsed = parseRecoveryEnvelope(record.raw);
  if (parsed.error || !parsed.envelope) return { error: parsed.error || 'This archive cannot be inspected.' };
  const state = { chars: 0, items: 0, truncated: false };
  const boards: any[] = [];
  for (const [key, board] of parsed.envelope.boards) {
    if (boards.length >= MAX_INSPECTED_BOARDS || state.items >= MAX_INSPECTED_ITEMS || state.chars >= MAX_INSPECTED_TEXT_CHARS) {
      state.truncated = true;
      break;
    }
    const output: any[] = [];
    const titleValue = typeof board.payload.title === 'string' ? board.payload.title : board.stableId;
    const title = titleValue.slice(0, Math.min(256, MAX_INSPECTED_TEXT_CHARS - state.chars));
    state.chars += title.length;
    if (title.length < titleValue.length) state.truncated = true;
    for (const item of board.desired) {
      if (state.truncated || state.items >= MAX_INSPECTED_ITEMS || state.chars >= MAX_INSPECTED_TEXT_CHARS) {
        state.truncated = true;
        break;
      }
      appendItemText(item, output, state);
    }
    boards.push({ key, title, text: output.join('') });
  }
  return { boards, truncated: state.truncated || boards.length < parsed.envelope.boards.length, flight: Boolean(parsed.envelope.flight) };
};

const archiveDate = (value: any) => {
  const timestamp = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(timestamp) ? new Date(timestamp).toLocaleString() : 'Unknown date';
};

const downloadArchive = (record: any) => {
  if (typeof record?.raw !== 'string') return false;
  const timestamp = typeof record.updatedAt === 'string' && Number.isFinite(Date.parse(record.updatedAt))
    ? new Date(record.updatedAt).toISOString().replace(/[:.]/g, '-')
    : 'unknown-date';
  const url = URL.createObjectURL(new Blob([record.raw], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `milaboard-recovery-archive-${timestamp}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
};

const sameScope = (left: any, right: any) => Boolean(left && right
  && left.actorId === right.actorId && left.authUserId === right.authUserId
  && left.boardKey === right.boardKey && left.stableBoardId === right.stableBoardId
  && left.namespace === right.namespace);
const sameJson = (left: any, right: any) => JSON.stringify(left) === JSON.stringify(right);

const recoveredChangeLabel = (kind: any) => {
  if (kind === 'todo-task') return 'To-do task text';
  if (kind === 'document-body') return 'Document body';
  return 'Note content';
};

const canApplyRecoveredChange = (currentItems: any, change: any) => {
  if (change.kind === 'new') return canApplyRecoveredNewNote({ currentItems, change });
  if (change.kind === 'todo-task') return canApplyRecoveredTodoTask({ currentItems, change });
  if (change.kind === 'document-body') return canApplyRecoveredDocument({ currentItems, change });
  return canApplyRecoveredNote({ currentItems, change });
};

const applyRecoveredChange = (currentItems: any, change: any) => {
  if (change.kind === 'new') return applyRecoveredNewNote(currentItems, change);
  if (change.kind === 'todo-task') return applyRecoveredTodoTaskContent(currentItems, change);
  if (change.kind === 'document-body') return applyRecoveredDocumentContent(currentItems, change, Date.now());
  return applyRecoveredNoteContent(currentItems, change, Date.now());
};

const queuedChangeContent = (queuedItem: any, change: any) => {
  if (change.kind === 'todo-task') return queuedItem?.type === 'todo' && queuedItem.data?.tasks?.find((task: any) => task.id === change.taskId)?.content;
  if (change.kind === 'document-body') return queuedItem?.type === 'document' && queuedItem.data?.content;
  return queuedItem?.type === 'note' && queuedItem.data?.content;
};

const planMatchesRecord = (plan: any, record: any, context: any) => Boolean(plan
  && plan.actorId === record.actorId && plan.archiveId === record.id
  && plan.generation === record.generation && plan.raw === record.raw
  && sameScope(context, plan.scope));

const commentDraftMatchesPlan = (candidate: any, plan: any) => Boolean(candidate.state === 'safe'
  && candidate.messageId === plan.commentDraft?.messageId
  && sameJson(candidate.content, plan.commentDraft?.content)
  && sameJson(candidate.scope, plan.commentDraft?.scope));

const findArchiveCommentDraft = (entries: any[], record: any, candidate: any) => entries.find((entry: any) => (
  validCommentReplyDraftOrigin(entry.recoverySource)
  && entry.recoverySource.archiveId === record.id
  && entry.recoverySource.generation === record.generation
  && entry.messageId === candidate.messageId && sameJson(entry.content, candidate.content)
));

const assertDraftContext = (context: any, plan: any, record: any, editorDraftRecovery: any) => {
  const reason = restoreBlockReason(context);
  if (reason || !sameScope(context, plan.scope) || context.actorId !== record.actorId
      || editorDraftRecovery?.actor !== record.actorId) {
    throw new Error(reason || 'The active account changed. The archive was left unchanged.');
  }
};

const assertDraftStorageAvailable = (editorDraftRecovery: any) => {
  if (typeof editorDraftRecovery?.listCommentReplyDrafts !== 'function'
      || typeof editorDraftRecovery?.upsertCommentReplyDraft !== 'function') {
    throw new Error('Comment draft storage is unavailable. The archive was left unchanged.');
  }
};

const assertActiveRestoreScope = (context: any, scope: any, actorId: any) => {
  if (!sameScope(context, scope) || context.actorId !== actorId) throw new Error('The active board or account changed. Review the archive again.');
  const reason = restoreBlockReason(context);
  if (reason) throw new Error(reason);
};

const getInitialRestoreContext = (getRestoreContext: any, actorId: any, expectedScope: any) => {
  const context = getRestoreContext?.();
  if (!context || context.actorId !== actorId) throw new Error('The active account changed. Select the archive again.');
  if (expectedScope && !sameScope(context, expectedScope)) throw new Error('The active board or account changed. Select the archive again.');
  const reason = restoreBlockReason(context);
  if (reason) throw new Error(reason);
  return context;
};

const parseArchivedBoardForContext = (record: any, context: any) => {
  const parsed = parseRecoveryEnvelope(record.raw);
  if (parsed.error || !parsed.envelope) throw new Error(parsed.error || 'This archive cannot be inspected.');
  const archivedBoard = archiveBoardForScope(parsed.envelope, context);
  if (!archivedBoard) throw new Error('This archive does not contain the active board. Open a board listed in the archive.');
  return { envelope: parsed.envelope, archivedBoard };
};

const archiveBoardForScope = (envelope: any, context: any) => envelope?.boards?.find(([, board]: any) => (
  board.shared === (context.namespace === 'shared') && board.stableId === context.stableBoardId
))?.[1] || null;

const fetchFreshRestoreBoard = async (initialContext: any, expectedScope: any, getRestoreContext: any) => {
  let payload;
  try {
    payload = await api.get(boardPathFor(initialContext.namespace === 'shared', initialContext.stableBoardId));
  } catch (error: any) {
    if (error?.status === 401) initialContext.onUnauthorized?.();
    throw error;
  }
  const context = getRestoreContext?.();
  if (!sameScope(context, expectedScope) || context.actorId !== initialContext.actorId) {
    throw new Error('The active board or account changed. Review the archive again.');
  }
  const reason = restoreBlockReason(context);
  if (reason) throw new Error(reason);
  const payloadBoardId = payload?.sharedBoardId || payload?.boardId;
  const payloadRole = context.namespace === 'shared' ? payload?.accessRole : 'owner';
  if (!payload || payloadBoardId !== context.stableBoardId || !Number.isSafeInteger(payload.revision)
      || !['owner', 'editor'].includes(payloadRole) || payload.readOnly === true || payload.trashed === true) {
    throw new Error('The board is no longer editable. The archive was left unchanged.');
  }
  const coordinator = context.coordinator;
  const beforeRegister = coordinator.getBoard(context.boardKey);
  if (!beforeRegister || beforeRegister.hasLocalChanges || coordinator.hasPending
      || coordinator.status !== 'saved' || payload.revision !== beforeRegister.revision) {
    throw new Error('The board changed while it was being checked. Refresh it and inspect the archive again.');
  }
  const accessRole = context.namespace === 'shared' ? payloadRole : 'owner';
  coordinator.updateBoardMetadata(context.boardKey, payload);
  coordinator.setBoardAccess(context.boardKey, accessRole, payload);
  const latestContext = getRestoreContext?.();
  const latestBoard = latestContext?.coordinator?.getBoard(latestContext.boardKey);
  if (!sameScope(latestContext, expectedScope) || latestContext.actorId !== initialContext.actorId
      || !latestBoard || latestBoard.revision !== payload.revision || latestBoard.hasLocalChanges
      || latestContext.coordinator.hasPending || latestContext.coordinator.status !== 'saved') {
    throw new Error('The board changed while it was being checked. Refresh it and inspect the archive again.');
  }
  return latestContext;
};

const getArchiveRecordSummary = (record: any) => {
  const parsed = typeof record.raw === 'string' ? parseRecoveryEnvelope(record.raw) : { envelope: null, error: 'Archive data is missing.' };
  const valid = !parsed.error && Boolean(parsed.envelope);
  if (!valid) return { valid, details: 'Format could not be verified. You can download this archive.' };
  const envelope: any = parsed.envelope;
  const boardCount = envelope?.boards?.length || 0;
  return { valid, details: `${boardCount} board${boardCount === 1 ? '' : 's'}${envelope.flight ? '. A save may still be pending.' : ''}` };
};

const archivedCommentStatusText = (state: any) => {
  if (state === 'safe') return 'The message is not in the current thread. Continue adds it as a local editable draft. It does not send the message or create notifications.';
  if (state === 'already-sent') return 'This message ID, author, and content are already on the thread. No draft is needed.';
  return 'The target thread or message ID changed. The archived message was not added as a draft.';
};

const safeChangeStatusText = (change: any) => {
  if (change.kind === 'new') return 'This new Note is not on the server. Restoring it creates one Note from the current board.';
  if (change.kind === 'todo-task') return `Task ${change.taskId} still matches the archive baseline.`;
  if (change.kind === 'document-body') return 'The current Document body matches the archive baseline.';
  return 'The current Note body matches the archive baseline.';
};

const conflictChangeStatusText = (change: any) => {
  if (change.kind === 'new') return 'This Note ID already exists with different content. It was not changed.';
  if (change.kind === 'todo-task') return `Task ${change.taskId} changed since the archive baseline. It was not changed.`;
  if (change.kind === 'document-body') return 'The current Document body changed since the archive baseline. It was not changed.';
  return 'This Note is missing or its current body changed. It was not changed.';
};

const changeStatusText = (change: any) => {
  if (change.state === 'safe') return safeChangeStatusText(change);
  if (change.state === 'already-saved') return 'This content is already saved on the server.';
  return conflictChangeStatusText(change);
};

const changeContentText = (kind: any, content: any, missingText: string | null) => {
  if (kind === 'todo-task') return getTodoTaskText({ content }).slice(0, 2_000);
  if (kind === 'document-body') return getDocumentText({ content }).slice(0, 2_000);
  if (missingText !== null && !content) return missingText;
  return getNoteText({ content }).slice(0, 2_000);
};

const restoreChangeButtonLabel = (change: any) => {
  if (change.kind === 'new') return 'Restore this new Note';
  if (change.kind === 'todo-task') return `Restore text for task ${change.taskId}`;
  if (change.kind === 'document-body') return 'Restore this Document body';
  return 'Restore this Note body';
};

function ArchivedCommentDraftArticle({ commentDraft, disabled, onContinue }: any) {
  return (
    <article className="border-t border-white/15 pt-2">
      <h3 className="font-semibold">Archived comment reply</h3>
      <p className="text-xs">{archivedCommentStatusText(commentDraft.state)}</p>
      <div className="mt-1 grid gap-2 text-xs">
        <div><span className="font-semibold">Archived message</span><pre className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap break-words">{getNoteText({ content: commentDraft.content }).slice(0, 2_000)}</pre></div>
      </div>
      {commentDraft.state === 'safe' && <>
        <p className="mt-2 text-xs">Sending later uses the normal comment action. Any @mentions can notify their recipients. The archive stays available.</p>
        <Button variant="link" size="small" type="button" disabled={disabled}
          onClick={onContinue}
          className="mt-2 font-semibold underline underline-offset-2 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
          Continue this comment as a draft
        </Button>
      </>}
    </article>
  );
}

function RestorePlanSection({ plan, isCurrent, disabled, onContinueDraft, onApply }: any) {
  return (
    <div className="space-y-2 rounded border border-white/15 p-2">
      <p className="text-xs">The archived request is never sent. This check compares supported archived content with the current server copy. Apply creates a new save from the current board.</p>
      {!isCurrent && <p role="status" className="text-xs">The board changed since this preview. Check the current board again before restoring.</p>}
      {plan.changes.length === 0 && !plan.commentDraft && <p className="text-xs">No supported content-only changes were found on this board.</p>}
      {plan.commentDraft && <ArchivedCommentDraftArticle
        commentDraft={plan.commentDraft}
        disabled={disabled}
        onContinue={onContinueDraft}
      />}
      {plan.changes.map((change: any) => (
        <RecoveryChangeArticle
          key={`${change.id}:${change.taskId || ''}`}
          change={change}
          disabled={disabled}
          onApply={() => onApply(change)}
        />
      ))}
    </div>
  );
}

function RecoveryChangeArticle({ change, disabled, onApply }: any) {
  return (
    <article className="border-t border-white/15 pt-2">
      <h3 className="font-semibold">{change.title}</h3>
      <p className="text-xs">{changeStatusText(change)}</p>
      <div className="mt-1 grid gap-2 text-xs md:grid-cols-2">
        <div><span className="font-semibold">Current text</span><pre className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap break-words">{changeContentText(change.kind, change.currentContent, '(not available)')}</pre></div>
        <div><span className="font-semibold">Archived text</span><pre className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap break-words">{changeContentText(change.kind, change.desiredContent, null)}</pre></div>
      </div>
      {change.state === 'safe' && <Button variant="link" size="small" type="button" disabled={disabled} onClick={onApply} className="mt-2 font-semibold underline underline-offset-2 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">{restoreChangeButtonLabel(change)}</Button>}
    </article>
  );
}

export default function RecoveryArchivePanel({ actorId, showUnavailable = false, archiveError = '', currentRuntimeId = '', getRestoreContext }: any) {
  const editorDraftRecovery: any = useEditorDraftRecovery();
  const reviewId = useId();
  const [reviewActor, setReviewActor] = useState('');
  const [archiveState, setArchiveState] = useState<any>({ actorId: '', records: [], loadError: '' });
  const [message, setMessage] = useState('');
  const [busyId, setBusyId] = useState('');
  const [inspection, setInspection] = useState<any>({ actorId: '', id: '', generation: null, raw: null, result: null });
  const [restorePlan, setRestorePlan] = useState<any>(null);

  const reviewOpen = reviewActor === actorId;
  useEffect(() => {
    if (!actorId) return;
    let active = true;
    let generation = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      const request = ++generation;
      listRecoveryArchives(actorId).then(next => {
        if (!active || request !== generation) return;
        // The current tab mirrors pending changes here, but only other
        // writers' copies need review. Reuse summaries for unchanged copies.
        setArchiveState((previous: any) => {
          const prior = new Map<string, any>(previous.actorId === actorId
            ? previous.records.map((entry: any) => [entry.record.id, entry]) : []);
          const records = next.filter((record: any) => record.runtimeId !== currentRuntimeId).map((record: any) => {
            const cached = prior.get(record.id);
            return cached && cached.record.generation === record.generation && cached.record.raw === record.raw
              ? cached : { record, ...getArchiveRecordSummary(record) };
          });
          return { actorId, records, loadError: '' };
        });
      }).catch(() => {
        if (active && request === generation) {
          setArchiveState({ actorId, records: [], loadError: 'Recovery archives are unavailable in this browser.' });
        }
      });
    };
    const stopListening = recoveryArchiveSync.subscribe(event => {
      const data = (event as CustomEvent).detail;
      if (data?.actorId !== actorId || data.runtimeId === currentRuntimeId || (!reviewOpen && !data.listChanged)) return;
      // Coalesce writes from another tab while keeping an open review current.
      timer ??= setTimeout(() => {
        timer = undefined;
        refresh();
      }, 250);
    });
    refresh();
    window.addEventListener('focus', refresh);
    return () => {
      active = false;
      clearTimeout(timer);
      stopListening();
      window.removeEventListener('focus', refresh);
    };
  }, [actorId, currentRuntimeId, reviewOpen]);

  const records = archiveState.actorId === actorId ? archiveState.records : [];
  const loadError = archiveState.actorId === actorId ? archiveState.loadError : '';
  const hasUnverifiedArchive = records.some(({ valid }: { valid: boolean }) => !valid);

  const currentRestoreContext = typeof getRestoreContext === 'function' ? getRestoreContext() : null;

  const makeRestorePlan = async (record: any, expectedScope: any = null) => {
    if (!record || record.actorId !== actorId || !await recoveryArchiveMatches(record)) {
      throw new Error('This archive changed. Refresh the recovery list and inspect it again.');
    }
    const initialContext = getInitialRestoreContext(getRestoreContext, actorId, expectedScope);
    const scope = {
      actorId: initialContext.actorId, authUserId: initialContext.authUserId, boardKey: initialContext.boardKey,
      stableBoardId: initialContext.stableBoardId, namespace: initialContext.namespace
    };
    const context = await fetchFreshRestoreBoard(initialContext, scope, getRestoreContext);
    assertActiveRestoreScope(context, scope, actorId);
    if (!await recoveryArchiveMatches(record)) throw new Error('This archive changed. Refresh the recovery list and inspect it again.');
    const { envelope, archivedBoard } = parseArchivedBoardForContext(record, context);
    const board = context.coordinator.getBoard(context.boardKey);
    if (!board || board.revision !== context.board.revision) throw new Error('The current board changed. Refresh it and inspect the archive again.');
    const changes = findRecoverableNoteChanges(archivedBoard, board.items || [], envelope.flight, context.boardKey);
    const commentBoardScope = context.namespace === 'shared' ? `shared:${context.stableBoardId}` : context.stableBoardId;
    const commentDraft = planArchivedCommentReplyDraft({
      envelope, archivedBoard, boardKey: commentBoardScope, stableBoardId: context.stableBoardId,
      currentItems: board.items || [], authUserId: context.authUserId
    });
    return {
      actorId: record.actorId, archiveId: record.id, generation: record.generation, raw: record.raw,
      scope, revision: board.revision, changes, commentDraft
    };
  };

  const checkRestore = async (record: any) => {
    setBusyId(record.id);
    setMessage('Checking current board access and supported content…');
    setRestorePlan(null);
    try {
      const nextPlan = await makeRestorePlan(record);
      setRestorePlan(nextPlan);
      setMessage(nextPlan.changes.length || nextPlan.commentDraft?.state === 'safe'
        ? 'Review the current content before restoring. No archive request was replayed.'
        : 'No supported content changes were found for this board.');
    } catch (error: any) {
      setMessage(error?.message || 'The current board could not be checked. The archive was left unchanged.');
    } finally { setBusyId(''); }
  };

  const applyRestore = async (record: any, change: any) => {
    setBusyId(record.id);
    const changeLabel = recoveredChangeLabel(change.kind);
    setMessage(`Rechecking the board before applying this ${changeLabel.toLowerCase()}…`);
    try {
      const plan: any = restorePlan;
      if (!planMatchesRecord(plan, record, currentRestoreContext)) {
        throw new Error('The archive, account, or board changed. Check the current board again.');
      }
      const refreshed = await makeRestorePlan(record, plan.scope);
      if (refreshed.revision !== plan.revision) {
        setRestorePlan(refreshed);
        setMessage('The board changed since this preview. Review the refreshed comparison before applying it.');
        return;
      }
      const refreshedChange = refreshed.changes.find(entry => entry.id === change.id
        && entry.kind === change.kind && (change.kind !== 'todo-task' || entry.taskId === change.taskId));
      if (!refreshedChange || refreshedChange.state !== 'safe') {
        setRestorePlan(refreshed);
        setMessage(refreshedChange?.state === 'already-saved'
          ? 'This content is already present on the server. No new save was made.'
          : 'This content changed since the preview. Review the refreshed comparison.');
        return;
      }
      const context = getRestoreContext?.();
      const reason = restoreBlockReason(context);
      if (reason || !sameScope(context, plan.scope)) throw new Error(reason || 'The active account or board changed.');
      let changed = false;
      const accepted = context.setItems((currentItems: any) => {
        const latest = getRestoreContext?.();
        const latestBoard = latest?.coordinator?.getBoard(latest.boardKey);
        if (restoreBlockReason(latest) || !sameScope(latest, plan.scope)
            || latestBoard?.revision !== plan.revision || latestBoard?.hasLocalChanges
            || !canApplyRecoveredChange(currentItems, refreshedChange)) return currentItems;
        const next = applyRecoveredChange(currentItems, refreshedChange);
        if (!next) return currentItems;
        changed = true;
        return next;
      });
      if (!accepted || !changed) {
        throw new Error('The content or board changed before the restore could be applied. Check the archive again.');
      }
      const queuedBoard = context.coordinator.getBoard(context.boardKey);
      const queuedItem = queuedBoard?.items?.find((item: any) => item?.id === change.id);
      const acceptedContent = queuedChangeContent(queuedItem, refreshedChange);
      if (!queuedBoard?.hasLocalChanges || !sameJson(acceptedContent, refreshedChange.desiredContent)) {
        throw new Error('The coordinator did not accept the content change. The archive was left unchanged.');
      }
      setRestorePlan(null);
      setMessage(refreshedChange.kind === 'new'
        ? 'The new Note was submitted as a new save. The archive remains unchanged. Check the save status before deleting it.'
        : `The ${recoveredChangeLabel(refreshedChange.kind)} was submitted as a new save. The archive remains unchanged. Check the save status before deleting it.`);
    } catch (error: any) {
      setRestorePlan(null);
      setMessage(error?.message || 'The content was not restored. The archive was left unchanged.');
    } finally { setBusyId(''); }
  };

  const continueArchivedCommentAsDraft = async (record: any) => {
    const plan: any = restorePlan;
    setBusyId(record.id);
    setMessage('Checking the archived comment target and current access…');
    try {
      if (!planMatchesRecord(plan, record, currentRestoreContext)) {
        throw new Error('The archive, account, or board changed. Check the current board again.');
      }
      const refreshed = await makeRestorePlan(record, plan.scope);
      const candidate = refreshed.commentDraft;
      if (refreshed.revision !== plan.revision) {
        setRestorePlan(refreshed);
        setMessage('The board changed since this check. Review the current board again before continuing the draft.');
        return;
      }
      if (!candidate || !commentDraftMatchesPlan(candidate, plan)) {
        setRestorePlan(refreshed);
        setMessage(candidate?.state === 'already-sent'
          ? 'This archived message is already on the thread. No draft was created.'
          : 'The archived message target changed or conflicts with the current thread. No draft was created.');
        return;
      }
      assertDraftContext(getRestoreContext?.(), plan, record, editorDraftRecovery);
      assertDraftStorageAvailable(editorDraftRecovery);
      const existing = editorDraftRecovery.listCommentReplyDrafts(candidate.scope);
      if (existing.some((entry: any) => entry.unavailable || entry.invalid || entry.foreignActor)) {
        throw new Error('The saved reply draft could not be checked safely. The archive was left unchanged.');
      }
      const sameArchiveDraft = findArchiveCommentDraft(existing, record, candidate);
      if (sameArchiveDraft) {
        setMessage(sameArchiveDraft.volatile
          ? 'This archived comment is already an editable draft in this tab. It is not stored for reload.'
          : 'This archived comment is already an editable draft for this thread. Nothing was sent.');
        return;
      }
      if (existing.length) {
        throw new Error('A reply draft already exists for this thread. It was left unchanged. Continue or resolve that draft first.');
      }
      const recoverySource = { kind: 'archive-comment-post', archiveId: record.id, generation: record.generation };
      editorDraftRecovery.upsertCommentReplyDraft(candidate.scope, candidate.content, candidate.messageId, null, { recoverySource });
      const stored = findArchiveCommentDraft(editorDraftRecovery.listCommentReplyDrafts(candidate.scope), record, candidate);
      if (!stored) throw new Error('The reply draft could not be stored safely. The recovery archive remains unchanged.');
      setRestorePlan(null);
      setMessage(stored.volatile
        ? 'The comment is an editable draft in this tab only. Nothing was sent. Download it before leaving or reloading.'
        : 'The comment is now an editable reply draft. Open the thread and choose Continue draft. Nothing was sent; the archive remains unchanged.');
    } catch (error: any) {
      setMessage(error?.message || 'The archived comment was not added as a draft. The archive was left unchanged.');
    } finally { setBusyId(''); }
  };

  const removeArchive = async (record: any) => {
    if (!window.confirm('Delete this browser recovery copy? It may be the only durable copy. The tab may still have a separate session copy.')) return;
    setBusyId(record.id);
    setMessage('');
    try {
      const deleted = await deleteRecoveryArchive(record);
      if (!deleted) {
        setMessage('This archive changed and was not deleted. Refresh the page and check it again.');
        return;
      }
      recoveryArchiveSync.dispatch({ actorId, runtimeId: record.runtimeId, listChanged: true });
      setArchiveState((current: any) => current.actorId === actorId
        ? { ...current, records: current.records.filter((entry: any) => entry.record.id !== record.id) }
        : current);
    } catch {
      setMessage('This archive could not be deleted. It was left unchanged.');
    } finally {
      setBusyId('');
    }
  };

  const toggleInspection = (record: any, close: boolean) => {
    setInspection(close ? { actorId, id: '', generation: null, raw: null, result: null } : { actorId, id: record.id, generation: record.generation, raw: record.raw, result: inspectArchive(record) });
    if (close) setRestorePlan(null);
  };

  const visibleLoadError = showUnavailable ? loadError : '';
  if (!visibleLoadError && !archiveError && records.length === 0) return null;
  const matchesInspection = (record: any) => inspection.actorId === actorId && inspection.id === record.id
    && inspection.generation === record.generation && inspection.raw === record.raw;

  return (
    <Banner aria-label="Recovery archives" className="mx-2 mt-2 min-w-0 shrink-0 rounded border border-accent/40 bg-ink px-3 py-1 text-sm text-white shadow-sm sm:mx-4">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <h2 className="font-semibold">{records.length === 0 ? 'Board recovery' : `Recovery archives (${records.length})`}</h2>
        {records.length > 0 && (
          <Button variant="link" size="small" type="button" aria-expanded={reviewOpen} aria-controls={reviewId}
            onClick={() => setReviewActor(reviewOpen ? '' : actorId)}
            className="font-semibold underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
            {reviewOpen ? 'Hide archives' : 'Review archives'}
          </Button>
        )}
      </div>
      {visibleLoadError && <p role="alert" className="text-xs">{visibleLoadError}</p>}
      {archiveError && <p role="alert" className="text-xs">{archiveError}</p>}
      {hasUnverifiedArchive && <p className="text-xs">Some archives could not be verified. You can download them.</p>}
      {message && <p role="status" className="text-xs">{message}</p>}
      {records.length > 0 && (
        <div id={reviewId} hidden={!reviewOpen} role="region" aria-label="Archive list" tabIndex={0}
          className="mt-1 max-h-[min(25dvh,16rem)] overflow-y-auto overscroll-contain px-1 pb-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white">
          {reviewOpen && <>
            <p className="text-xs">A copy can include changes already saved to the server. Review or download the copy before you delete it.</p>
            <ul className="mt-2 space-y-2">
              {records.map(({ record, valid, details }: { record: any; valid: boolean; details: string }, index: number) => {
                const isInspected = matchesInspection(record);
                const selected: any = isInspected ? inspection.result : null;
                const hasRestorePlan = planMatchesRecord(restorePlan, record, currentRestoreContext);
                const isRestorePlanCurrent = hasRestorePlan && currentRestoreContext?.board?.revision === restorePlan.revision;
                const selectedRestorePlan: any = hasRestorePlan ? restorePlan : null;
                const restoreActionDisabled = !isRestorePlanCurrent || busyId === record.id || Boolean(restoreBlockReason(currentRestoreContext));
                const renderInspection = () => (
                  <>
                    {selected?.error && <p role="alert" className="mt-2 text-xs">{selected.error}</p>}
                    {selected?.boards && <div className="mt-3 space-y-3 border-t border-white/15 pt-3">
                      <p className="text-xs">This is saved local text. It may already be on the server, or access may have changed. Inspection does not restore or change content. Links are shown as text only.</p>
                      {selected.truncated && <p role="status" className="text-xs">This preview reached its archive-wide size limit. Some boards or text are not shown. Download the archive for a complete copy.</p>}
                      {typeof getRestoreContext === 'function' && <Button variant="link" size="small" type="button" disabled={busyId === record.id} onClick={() => { void checkRestore(record); }} className="font-semibold underline underline-offset-2 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">Check current board for supported changes</Button>}
                      {selectedRestorePlan && <RestorePlanSection
                        plan={selectedRestorePlan}
                        isCurrent={isRestorePlanCurrent}
                        disabled={restoreActionDisabled}
                        onContinueDraft={() => { void continueArchivedCommentAsDraft(record); }}
                        onApply={(change: any) => { void applyRestore(record, change); }}
                      />}
                      {selected.boards.map((board: any) => <section key={board.key} aria-label={`Archived text for ${board.title}`}>
                        <h3 className="font-semibold">{board.title}</h3>
                        {board.text ? <pre className="mt-1 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded bg-black/20 p-2 text-xs">{board.text}</pre> : <p className="mt-1 text-xs">No supported text content was found.</p>}
                      </section>)}
                    </div>}
                  </>
                );
                return (
                  <li key={record.id || `${record.updatedAt || 'archive'}-${index}`} className="border-t border-white/15 pt-2">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="min-w-0 flex-1">{archiveDate(record.updatedAt)}. {details}</span>
                      {valid && <Button variant="link" size="small" type="button" onClick={() => toggleInspection(record, isInspected)} aria-expanded={isInspected} className="shrink-0 font-semibold underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">{isInspected ? 'Close inspection' : 'Inspect text'}</Button>}
                      {typeof record.raw === 'string' && <Button variant="link" size="small" type="button" onClick={() => downloadArchive(record)} className="shrink-0 font-semibold underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">Download copy</Button>}
                      {valid && <Button variant="link" size="small" type="button" disabled={busyId === record.id} onClick={() => removeArchive(record)} className="shrink-0 underline underline-offset-2 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">Delete archive</Button>}
                    </div>
                    {renderInspection()}
                  </li>
                );
              })}
            </ul>
          </>}
        </div>
      )}
    </Banner>
  );
}
