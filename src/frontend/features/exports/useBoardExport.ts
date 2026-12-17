import { getBoardTitle } from '../../../shared/domain/containerContent';
import { collectFileAttachmentIds } from '../../../shared/domain/attachmentReferences';
import { attachmentBasePath } from '../../../cards/file/attachmentTransport';
import { createBoardAttachmentArchive } from './boardAttachmentArchive';
import { api } from '../../lib/api';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { LayoutExportQuality } from './boardLayoutExport';
import { boardPathFor } from '../../../shared/api/routes';
function downloadBlob(blob: any, filename: any) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function safeDocumentFilename(title: any, extension: any) {
  const cleaned = Array.from(String(title || 'board').normalize('NFC'), character => {
    const code = character.charCodeAt(0);
    return code < 32 || code === 127 ? '-' : character;
  }).join('');
  const base = cleaned.replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim().replace(/[. ]+$/g, '') || 'board';
  return `${Array.from(base).slice(0, 120).join('')}.${extension}`;
}

const snapshotMatchesScope = (snapshot: any, scope: any) => Boolean(snapshot)
  && snapshot.boardKey === scope.boardKey && snapshot.stableBoardId === scope.stableBoardId
  && snapshot.namespace === scope.namespace && snapshot.actorIdentity === scope.actorIdentity
  && Boolean(snapshot.boardLoaded) && snapshot.loadedBoardKey === scope.boardKey;

/** Read the committed board items for export and copy them. */
function readExportRoot(snapshot: any, scope: any) {
  if (!snapshotMatchesScope(snapshot, scope)) throw new Error('This board is still loading. Try the export again.');
  const board = snapshot.coordinator.getBoard(snapshot.boardKey);
  if (!board || !Array.isArray(board.items)) throw new Error('This board is not available for export. Try again when it has loaded.');
  return {
    boardId: snapshot.stableBoardId,
    title: getBoardTitle(snapshot.title),
    items: structuredClone(board.items),
    attachments: board.payload?.attachments || {},
    background: board.payload?.background?.color
  };
}

async function exportBackupJson(root: any, current: () => boolean) {
  const { createBoardBackupBlob, getBoardBackupFilename, MAX_BOARD_BACKUP_BYTES } = await import('../../components/boardBackup');
  if (!current()) return false;
  const blob = createBoardBackupBlob({ version: '1.0.0', boardTitle: root.title, items: root.items });
  if (blob.size > MAX_BOARD_BACKUP_BYTES) throw new Error('This backup is larger than 10 MB and cannot be downloaded.');
  if (!current()) return false;
  downloadBlob(blob, getBoardBackupFilename(root.title));
  return true;
}

async function exportAttachmentsArchive(root: any, snapshot: any, abortRef: any, current: () => boolean) {
  const attachmentIds = collectFileAttachmentIds(root.items);
  if (!attachmentIds.size) throw new Error('No files found on this board.');
  const controller = new AbortController();
  abortRef.current = controller;
  const payload = await api.get(boardPathFor(snapshot.namespace === 'shared', root.boardId), {
    signal: controller.signal, cache: 'no-store'
  });
  if (!current()) return false;
  const returnedBoardId = payload?.sharedBoardId || payload?.boardId;
  if (returnedBoardId !== root.boardId) throw new Error('This board is not available for export. Refresh and try again.');
  const result = await createBoardAttachmentArchive({
    items: root.items,
    attachments: payload.attachments,
    attachmentPath: attachmentBasePath(snapshot.namespace, root.boardId),
    signal: controller.signal,
    isCurrent: current
  });
  if (!current()) return false;
  downloadBlob(result.blob, safeDocumentFilename(root.title, 'zip'));
  return true;
}

async function loadExportChildBoard(snapshot: any, id: any, signal: AbortSignal) {
  const { api } = await import('../../lib/api');
  const payload = await api.get(boardPathFor(snapshot.namespace === 'shared', id), { signal, cache: 'no-store' });
  const returnedBoardId = payload?.sharedBoardId || payload?.boardId;
  if (returnedBoardId !== id) throw new Error('A child board could not be verified. Export stopped.');
  const cachedKey = snapshot.namespace === 'shared' ? `shared:${id}` : id;
  const cached = snapshot.coordinator.getBoard(cachedKey);
  const items = cached?.hasLocalChanges === true && Array.isArray(cached.items)
    ? structuredClone(cached.items)
    : payload?.items;
  return { boardId: returnedBoardId, title: getBoardTitle(payload?.breadcrumbs?.at?.(-1)?.title), items };
}

const DOCUMENT_FORMATS: Record<string, { extension: string; mime: string | null }> = {
  docx: { extension: 'docx', mime: null },
  pdf: { extension: 'pdf', mime: null },
  markdown: { extension: 'md', mime: 'text/markdown;charset=utf-8' },
  text: { extension: 'txt', mime: 'text/plain;charset=utf-8' },
};

async function exportDocumentFile(root: any, snapshot: any, format: string, includeSubboards: boolean, abortRef: any, current: () => boolean) {
  if (!Object.hasOwn(DOCUMENT_FORMATS, format)) throw new Error('Choose a supported export format.');
  const controller = new AbortController();
  abortRef.current = controller;
  const [{ collectExportBoards }, { serializeBoardDocumentAsync }] = await Promise.all([
    import('./collectExportBoards'), import('./boardDocumentExportClient')
  ]);
  if (!current()) return false;
  const documentData = await collectExportBoards(root, {
    includeSubboards,
    signal: controller.signal,
    isCurrent: current,
    loadBoard: (id: any) => loadExportChildBoard(snapshot, id, controller.signal)
  });
  if (!current()) return false;
  const result = await serializeBoardDocumentAsync(documentData, format === 'pdf' ? 'text' : format, { signal: controller.signal });
  if (!current()) return false;
  const { extension, mime } = DOCUMENT_FORMATS[format];
  let blob = mime ? new Blob([result], { type: mime }) : result;
  if (format === 'pdf') {
    const { createBoardTextPdf } = await import('./documentExport');
    blob = await createBoardTextPdf(root.title, result, controller.signal);
  }
  if (!current()) return false;
  downloadBlob(blob, safeDocumentFilename(root.title, extension));
  return true;
}

export function useBoardExport({ getSnapshot, getScope, finishActiveEditor, isCurrent, scopeKey }: any) {
  const [busyScope, setBusyScope] = useState<any>(null);
  const [errorState, setErrorState] = useState<any>(null);
  const generationRef = useRef(0);
  const abortRef = useRef<any>(null);
  const mountedRef = useRef(true);

  const cancel = useCallback(() => {
    generationRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    if (mountedRef.current) setBusyScope(null);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      generationRef.current += 1;
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

  useEffect(() => {
    generationRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    // A route change must clear the visible export state and cancel stale work.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setBusyScope(null);
    setErrorState(null);
  }, [scopeKey]);

  const busy = busyScope?.scopeKey === scopeKey;
  const error = errorState?.scopeKey === scopeKey ? errorState.message : '';

  const exportBoard = useCallback(async ({ format = 'json', includeSubboards = false, quality = 'normal', action }: {
    format?: string;
    includeSubboards?: boolean;
    quality?: LayoutExportQuality;
    action?: 'cancel';
  } = {}) => {
    cancel();
    if (action === 'cancel') return false;
    const generation = generationRef.current;
    const scope = getScope();
    const current = () => mountedRef.current && generationRef.current === generation && isCurrent(scope);
    const reportExportError = (caught: any) => {
      if (current() && caught?.name !== 'AbortError') {
        setErrorState({ scopeKey, generation, message: caught?.message || 'Could not export this board.' });
      }
    };
    setErrorState(null);
    setBusyScope({ scopeKey, generation });
    try {
      const editorScope = scope.namespace === 'shared' ? `shared:${scope.stableBoardId}` : scope.stableBoardId;
      const finished = await finishActiveEditor?.(editorScope);
      if (finished === false) throw new Error('Finish the current edit before exporting. Your draft is still open.');
      if (!current()) return false;

      // Read the committed desired items after the editor saves the current edit.
      const snapshot = getSnapshot(scope);
      if (format === 'attachments') {
        if (!snapshotMatchesScope(snapshot, scope)) throw new Error('This board is still loading. Try the export again.');
        await snapshot.coordinator.flush();
        if (!current()) return false;
        const root = readExportRoot(getSnapshot(scope), scope);
        return await exportAttachmentsArchive(root, snapshot, abortRef, current);
      }
      const root = readExportRoot(snapshot, scope);
      if (format === 'json') return await exportBackupJson(root, current);
      if (format === 'layout-png' || format === 'layout-pdf') {
        const controller = new AbortController();
        abortRef.current = controller;
        const { exportBoardLayout } = await import('./boardLayoutExport');
        if (!current()) return false;
        const { blob, missing } = await exportBoardLayout({
          ...root, format, quality,
          attachmentPath: attachmentBasePath(snapshot.namespace, root.boardId), signal: controller.signal
        });
        if (!current()) return false;
        downloadBlob(blob, safeDocumentFilename(`${root.title}-layout`, format === 'layout-png' ? 'png' : 'pdf'));
        return { missing };
      }
      return await exportDocumentFile(root, snapshot, format, includeSubboards, abortRef, current);
    } catch (caught: any) {
      reportExportError(caught);
      return false;
    } finally {
      if (generationRef.current === generation && mountedRef.current) {
        abortRef.current = null;
        setBusyScope(null);
      }
    }
  }, [cancel, finishActiveEditor, getScope, getSnapshot, isCurrent, scopeKey]);

  return { exportBoard, busy, error, dismissError: () => setErrorState(null), cancel };
}
