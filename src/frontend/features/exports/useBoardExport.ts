import { getBoardTitle } from '../../../shared/domain/containerContent';
import { collectFileAttachmentIds } from '../../../shared/domain/attachmentReferences';
import { attachmentBasePath } from '../files/attachmentTransport';
import { createBoardAttachmentArchive } from './boardAttachmentArchive';
import { api } from '../../lib/api';
import { useCallback, useEffect, useRef, useState } from 'react';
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

  const exportBoard = useCallback(async ({ format = 'json', includeSubboards = false }: any = {}) => {
    cancel();
    const generation = generationRef.current;
    const scope = getScope();
    const current = () => mountedRef.current && generationRef.current === generation && isCurrent(scope);
    setErrorState(null);
    setBusyScope({ scopeKey, generation });
    try {
      const editorScope = scope.namespace === 'shared' ? `shared:${scope.stableBoardId}` : scope.stableBoardId;
      const finished = await finishActiveEditor?.(editorScope);
      if (finished === false) throw new Error('Finish the current edit before exporting. Your draft is still open.');
      if (!current()) return false;

      // Read the committed desired items after the editor saves the current edit.
      const snapshot = getSnapshot(scope);
      if (!snapshot || snapshot.boardKey !== scope.boardKey || snapshot.stableBoardId !== scope.stableBoardId
          || snapshot.namespace !== scope.namespace || snapshot.actorIdentity !== scope.actorIdentity
          || !snapshot.boardLoaded || snapshot.loadedBoardKey !== scope.boardKey) throw new Error('This board is still loading. Try the export again.');
      const board = snapshot.coordinator.getBoard(snapshot.boardKey);
      if (!board || !Array.isArray(board.items)) throw new Error('This board is not available for export. Try again when it has loaded.');
      const root = {
        boardId: snapshot.stableBoardId,
        title: getBoardTitle(snapshot.title),
        items: structuredClone(board.items)
      };

      if (format === 'json') {
        const { createBoardBackupBlob, getBoardBackupFilename, MAX_BOARD_BACKUP_BYTES } = await import('../../components/boardBackup');
        if (!current()) return false;
        const blob = createBoardBackupBlob({ version: '1.0.0', boardTitle: root.title, items: root.items });
        if (blob.size > MAX_BOARD_BACKUP_BYTES) throw new Error('This backup is larger than 10 MB and cannot be downloaded.');
        if (!current()) return false;
        downloadBlob(blob, getBoardBackupFilename(root.title));
        return true;
      }
      if (format === 'attachments') {
        const attachmentIds = collectFileAttachmentIds(root.items);
        if (!attachmentIds.size) throw new Error('No files found on this board.');
        const controller = new AbortController();
        abortRef.current = controller;
        const pathNamespace = snapshot.namespace === 'shared' ? 'shared-boards' : 'boards';
        const payload = await api.get(`/api/${pathNamespace}/${encodeURIComponent(root.boardId)}`, {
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
      if (!['docx', 'markdown', 'text'].includes(format)) throw new Error('Choose a supported export format.');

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
        loadBoard: async (id: any) => {
          const pathNamespace = snapshot.namespace === 'shared' ? 'shared-boards' : 'boards';
          const { api } = await import('../../lib/api');
          const payload = await api.get(`/api/${pathNamespace}/${encodeURIComponent(id)}`, { signal: controller.signal, cache: 'no-store' });
          const returnedBoardId = payload?.sharedBoardId || payload?.boardId;
          if (returnedBoardId !== id) throw new Error('A child board could not be verified. Export stopped.');
          const cachedKey = snapshot.namespace === 'shared' ? `shared:${id}` : id;
          const cached = snapshot.coordinator.getBoard(cachedKey);
          const items = cached?.hasLocalChanges === true && Array.isArray(cached.items)
            ? structuredClone(cached.items)
            : payload?.items;
          return { boardId: returnedBoardId, title: getBoardTitle(payload?.breadcrumbs?.at?.(-1)?.title), items };
        }
      });
      if (!current()) return false;
      const result = await serializeBoardDocumentAsync(documentData, format, { signal: controller.signal });
      const extension = format === 'markdown' ? 'md' : format === 'docx' ? 'docx' : 'txt';
      const blob = format === 'docx' ? result : new Blob([result], { type: format === 'markdown' ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8' });
      if (!current()) return false;
      downloadBlob(blob, safeDocumentFilename(root.title, extension));
      return true;
    } catch (caught: any) {
      if (current() && caught?.name !== 'AbortError') setErrorState({ scopeKey, generation, message: caught?.message || 'Could not export this board.' });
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
