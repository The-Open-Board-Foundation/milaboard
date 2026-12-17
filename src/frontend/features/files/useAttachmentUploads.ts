import { useLayoutEffect, useMemo, useSyncExternalStore } from 'react';
import { createId } from '../../../shared/id';
import { attachmentBasePath, deleteUnclaimedAttachment, uploadAttachment } from './attachmentTransport';
import { detectRasterMime, readRasterDimensions } from './rasterImageUtils';

const MAX_ACTIVE_UPLOADS = 2;
const EMPTY_SNAPSHOT = Object.freeze({ uploads: [], pendingAttachments: {} });

function formatBytes(value: any) {
  if (value >= 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(0)} MB`;
  if (value >= 1024) return `${(value / 1024).toFixed(0)} KB`;
  return `${value} B`;
}

function createUploadManager(scope: any) {
  let options: Record<string, any> = {};
  let snapshot = EMPTY_SNAPSHOT;
  let disposed = false;
  const listeners = new Set<any>();
  const queue: any[] = [];
  const active = new Map<any, any>();
  const batches = new Set<any>();

  const settleBatch = (batch: any, attachmentId: any) => {
    if (!batch || batch.settled) return;
    batch.settled = true;
    batches.delete(batch);
    batch.resolve(attachmentId);
  };
  const waitForBatch = (batch: any, signal: any) => new Promise(resolve => {
    if (signal.aborted) return resolve(null);
    const abort = () => { signal.removeEventListener('abort', abort); resolve(null); };
    signal.addEventListener('abort', abort, { once: true });
    batch.ready.then((value: any) => { signal.removeEventListener('abort', abort); resolve(value); });
  });

  const emit = () => { for (const listener of listeners) listener(); };
  const setSnapshot = (next: any) => { snapshot = next; emit(); };
  const updateUpload = (id: any, changes: any) => setSnapshot({
    ...snapshot,
    uploads: snapshot.uploads.map((upload: any) => upload.id === id ? { ...upload, ...changes } : upload)
  });
  const updatePending = (metadata: any, removeId: any = null) => {
    const next: Record<string, any> = { ...snapshot.pendingAttachments };
    if (metadata) next[metadata.id] = metadata;
    if (removeId) delete next[removeId];
    setSnapshot({ ...snapshot, pendingAttachments: next });
  };

  const settleFirstUpload = (batch: any, placement: any, attachmentId: string | null) => {
    if (batch && placement.offset === 0) settleBatch(batch, attachmentId);
  };

  const startUpload = async (entry: any) => {
    if (disposed || !scope.canEdit) {
      updateUpload(entry.id, { status: 'cancelled', progress: 0 });
      return;
    }
    const controller = new AbortController();
    active.set(entry.id, controller);
    updateUpload(entry.id, { status: 'uploading', progress: 0, error: '' });
    let uploaded = null;
    let accepted = false;
    const isCancelled = () => disposed || controller.signal.aborted;
    const discardUpload = async (attachmentId: string, removeFromPending = false) => {
      await deleteUnclaimedAttachment(scope.path, attachmentId);
      uploaded = null;
      if (removeFromPending) updatePending(null, attachmentId);
    };
    const markCancelled = () => updateUpload(entry.id, { status: 'cancelled', progress: 0 });
    const reportFailure = (error: any) => {
      if (error?.name === 'AbortError') markCancelled();
      else updateUpload(entry.id, { status: 'error', error: error?.message || 'Upload failed.' });
    };
    const cleanup = () => {
      settleFirstUpload(entry.batch, entry.placement, null);
      active.delete(entry.id);
      pump();
    };
    try {
      const rasterMime = await detectRasterMime(entry.file, controller.signal);
      if (isCancelled()) throw new DOMException('Upload cancelled.', 'AbortError');
      if (entry.placement.rasterOnly && !rasterMime) throw new Error('Choose a PNG, JPEG, GIF, or WebP image.');
      const attachment: any = await uploadAttachment(scope.path, entry.file, entry.uploadKey,
        (progress: any) => updateUpload(entry.id, { progress }), controller.signal, rasterMime);
      uploaded = attachment;
      const imageDimensions = rasterMime ? await readRasterDimensions(entry.file, controller.signal, rasterMime) : null;
      if (isCancelled()) {
        await discardUpload(attachment.id);
        markCancelled();
        return;
      }
      let placement = entry.placement;
      if (entry.batch && placement.offset > 0) {
        const acceptedAttachmentId = await waitForBatch(entry.batch, controller.signal);
        if (!acceptedAttachmentId || isCancelled()) {
          await discardUpload(attachment.id);
          markCancelled();
          return;
        }
        placement = { ...placement, expectedAttachmentId: acceptedAttachmentId };
      }
      updatePending({ ...attachment, pendingUpload: true });
      accepted = options.onCreateFile?.(attachment, placement, scope.key, imageDimensions);
      if (accepted !== true) {
        await discardUpload(attachment.id, true);
        markCancelled();
        return;
      }
      settleFirstUpload(entry.batch, placement, attachment.id);
      updateUpload(entry.id, { status: 'complete', progress: 100, attachment, file: null });
      uploaded = null;
    } catch (error: any) {
      if (uploaded && accepted !== true) await discardUpload(uploaded.id, true);
      reportFailure(error);
    } finally {
      cleanup();
    }
  };

  function pump() {
    while (!disposed && active.size < MAX_ACTIVE_UPLOADS && queue.length) {
      const entry = queue.shift();
      if (entry) void startUpload(entry);
    }
  }

  const manager = {
    attach() { disposed = false; },
    subscribe(listener: any) { listeners.add(listener); return () => listeners.delete(listener); },
    getSnapshot() { return snapshot; },
    setOptions(nextOptions: any) {
      options = nextOptions;
      const confirmed = new Set<any>(Object.keys(nextOptions.confirmedAttachments || {}));
      if (confirmed.size) {
        const pending: Record<string, any> = { ...snapshot.pendingAttachments };
        for (const id of confirmed) delete pending[id];
        if (Object.keys(pending).length !== Object.keys(snapshot.pendingAttachments).length) {
          setSnapshot({ ...snapshot, pendingAttachments: pending });
        }
      }
    },
    uploadFiles(fileList: any, placement: any = { section: 'unsorted' }) {
      if (disposed || !scope.canEdit || !scope.path) return [];
      if (placement.targetId && snapshot.uploads.some((upload: any) => (
        upload.placement?.targetId === placement.targetId && ['queued', 'uploading'].includes(upload.status)
      ))) return [];
      const files = Array.from(fileList || []).filter((file): boolean => file instanceof File);
      let batch = null;
      if (placement.targetId && files.length > 1) {
        let resolve;
        const ready = new Promise(done => { resolve = done; });
        batch = { ready, resolve, settled: false };
        batches.add(batch);
      }
      const entries = files.map((file: any, index) => {
        const maxFileBytes = options.maxFileBytes;
        const tooLarge = Number.isSafeInteger(maxFileBytes) && maxFileBytes > 0 && file.size > maxFileBytes;
        return {
          id: createId(), name: file.name, file, uploadKey: createId(),
          placement: { ...placement, offset: index }, scope: { key: scope.key }, batch,
          status: tooLarge ? 'error' : 'queued', progress: 0,
          error: tooLarge ? `This file is larger than the ${formatBytes(maxFileBytes)} limit.` : ''
        };
      });
      if (!entries.length) return [];
      if (entries[0].status === 'error') settleBatch(batch, null);
      setSnapshot({ ...snapshot, uploads: [...snapshot.uploads, ...entries] });
      queue.push(...entries.filter(entry => entry.status === 'queued'));
      pump();
      return entries.map(entry => entry.id);
    },
    cancelUpload(id: any) {
      const controller = active.get(id);
      if (controller) controller.abort();
      else {
        const index = queue.findIndex(entry => entry.id === id);
        if (index >= 0) {
          const [entry] = queue.splice(index, 1);
          settleFirstUpload(entry.batch, entry.placement, null);
        }
        updateUpload(id, { status: 'cancelled', progress: 0 });
      }
    },
    retryUpload(id: any) {
      const upload: any = snapshot.uploads.find((entry: any) => entry.id === id);
      if (!upload || upload.status !== 'error' || !upload.file || disposed) return;
      const maxFileBytes = options.maxFileBytes;
      if (Number.isSafeInteger(maxFileBytes) && maxFileBytes > 0 && upload.file.size > maxFileBytes) return;
      const next = { ...upload, status: 'queued', error: '', progress: 0 };
      queue.push(next);
      updateUpload(id, { status: 'queued', error: '', progress: 0 });
      pump();
    },
    dismissUploads() {
      setSnapshot({ ...snapshot, uploads: snapshot.uploads.filter((upload: any) => ['queued', 'uploading'].includes(upload.status)) });
    },
    dispose() {
      disposed = true;
      for (const batch of batches) settleBatch(batch, null);
      queue.length = 0;
      for (const controller of active.values()) controller.abort();
      active.clear();
      listeners.clear();
    }
  };
  return manager;
}

export function useAttachmentUploads({ actorKey, boardId, namespace, canEdit, maxFileBytes, confirmedAttachments = {}, onCreateFile }: any) {
  const scope = useMemo(() => ({
    key: `${actorKey || ''}\u0000${namespace || 'owner'}\u0000${boardId || ''}`,
    path: boardId ? attachmentBasePath(namespace, boardId) : '',
    canEdit: Boolean(canEdit)
  }), [actorKey, boardId, namespace, canEdit]);
  const manager = useMemo(() => createUploadManager(scope), [scope]);

  useLayoutEffect(() => {
    manager.attach();
    return () => manager.dispose();
  }, [manager]);
  useLayoutEffect(() => {
    manager.setOptions({ maxFileBytes, confirmedAttachments, onCreateFile });
  }, [confirmedAttachments, manager, maxFileBytes, onCreateFile]);

  const snapshot = useSyncExternalStore(manager.subscribe, manager.getSnapshot, manager.getSnapshot);
  return {
    ...snapshot,
    uploadFiles: manager.uploadFiles,
    cancelUpload: manager.cancelUpload,
    retryUpload: manager.retryUpload,
    dismissUploads: manager.dismissUploads
  };
}
