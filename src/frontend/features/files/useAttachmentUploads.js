import { useLayoutEffect, useMemo, useSyncExternalStore } from 'react';
import { createId } from '../../../shared/id.js';
import { attachmentBasePath, deleteUnclaimedAttachment, uploadAttachment } from './attachmentTransport.js';
import { detectRasterMime, readRasterDimensions } from './rasterImageUtils.js';

const MAX_ACTIVE_UPLOADS = 2;
const EMPTY_SNAPSHOT = Object.freeze({ uploads: [], pendingAttachments: {} });

function formatBytes(value) {
  if (value >= 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(0)} MB`;
  if (value >= 1024) return `${(value / 1024).toFixed(0)} KB`;
  return `${value} B`;
}

function createUploadManager(scope) {
  let options = {};
  let snapshot = EMPTY_SNAPSHOT;
  let disposed = false;
  const listeners = new Set();
  const queue = [];
  const active = new Map();
  const batches = new Set();

  const settleBatch = (batch, attachmentId) => {
    if (!batch || batch.settled) return;
    batch.settled = true;
    batches.delete(batch);
    batch.resolve(attachmentId);
  };
  const waitForBatch = (batch, signal) => new Promise(resolve => {
    if (signal.aborted) return resolve(null);
    const abort = () => { signal.removeEventListener('abort', abort); resolve(null); };
    signal.addEventListener('abort', abort, { once: true });
    batch.ready.then(value => { signal.removeEventListener('abort', abort); resolve(value); });
  });

  const emit = () => { for (const listener of listeners) listener(); };
  const setSnapshot = next => { snapshot = next; emit(); };
  const updateUpload = (id, changes) => setSnapshot({
    ...snapshot,
    uploads: snapshot.uploads.map(upload => upload.id === id ? { ...upload, ...changes } : upload)
  });
  const updatePending = (metadata, removeId = null) => {
    const next = { ...snapshot.pendingAttachments };
    if (metadata) next[metadata.id] = metadata;
    if (removeId) delete next[removeId];
    setSnapshot({ ...snapshot, pendingAttachments: next });
  };

  const startUpload = async entry => {
    if (disposed || !scope.canEdit) {
      updateUpload(entry.id, { status: 'cancelled', progress: 0 });
      return;
    }
    const controller = new AbortController();
    active.set(entry.id, controller);
    updateUpload(entry.id, { status: 'uploading', progress: 0, error: '' });
    let uploaded = null;
    let accepted = false;
    try {
      const rasterMime = await detectRasterMime(entry.file, controller.signal);
      if (disposed || controller.signal.aborted) throw new DOMException('Upload cancelled.', 'AbortError');
      const attachment = await uploadAttachment(scope.path, entry.file, entry.uploadKey,
        progress => updateUpload(entry.id, { progress }), controller.signal, rasterMime);
      uploaded = attachment;
      const imageDimensions = rasterMime ? await readRasterDimensions(entry.file, controller.signal, rasterMime) : null;
      if (disposed || controller.signal.aborted) {
        await deleteUnclaimedAttachment(scope.path, attachment.id);
        uploaded = null;
        updateUpload(entry.id, { status: 'cancelled', progress: 0 });
        return;
      }
      let placement = entry.placement;
      if (entry.batch && placement.offset > 0) {
        const acceptedAttachmentId = await waitForBatch(entry.batch, controller.signal);
        if (!acceptedAttachmentId || disposed || controller.signal.aborted) {
          await deleteUnclaimedAttachment(scope.path, attachment.id);
          uploaded = null;
          updateUpload(entry.id, { status: 'cancelled', progress: 0 });
          return;
        }
        placement = { ...placement, expectedAttachmentId: acceptedAttachmentId };
      }
      updatePending(attachment);
      accepted = options.onCreateFile?.(attachment, placement, scope.key, imageDimensions);
      if (accepted !== true) {
        await deleteUnclaimedAttachment(scope.path, attachment.id);
        uploaded = null;
        updatePending(null, attachment.id);
        updateUpload(entry.id, { status: 'cancelled', progress: 0 });
        return;
      }
      if (entry.batch && placement.offset === 0) settleBatch(entry.batch, attachment.id);
      updateUpload(entry.id, { status: 'complete', progress: 100, attachment, file: null });
      uploaded = null;
    } catch (error) {
      if (uploaded && accepted !== true) {
        await deleteUnclaimedAttachment(scope.path, uploaded.id);
        updatePending(null, uploaded.id);
      }
      if (error?.name === 'AbortError') updateUpload(entry.id, { status: 'cancelled', progress: 0 });
      else updateUpload(entry.id, { status: 'error', error: error?.message || 'Upload failed.' });
    } finally {
      if (entry.batch && entry.placement.offset === 0) settleBatch(entry.batch, null);
      active.delete(entry.id);
      pump();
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
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    getSnapshot() { return snapshot; },
    setOptions(nextOptions) {
      options = nextOptions;
      const confirmed = new Set(Object.keys(nextOptions.confirmedAttachments || {}));
      if (confirmed.size) {
        const pending = { ...snapshot.pendingAttachments };
        for (const id of confirmed) delete pending[id];
        if (Object.keys(pending).length !== Object.keys(snapshot.pendingAttachments).length) {
          setSnapshot({ ...snapshot, pendingAttachments: pending });
        }
      }
    },
    uploadFiles(fileList, placement = { section: 'unsorted' }) {
      if (disposed || !scope.canEdit || !scope.path) return [];
      if (placement.targetId && snapshot.uploads.some(upload => (
        upload.placement?.targetId === placement.targetId && ['queued', 'uploading'].includes(upload.status)
      ))) return [];
      const files = Array.from(fileList || []).filter(file => file instanceof File);
      let batch = null;
      if (placement.targetId && files.length > 1) {
        let resolve;
        const ready = new Promise(done => { resolve = done; });
        batch = { ready, resolve, settled: false };
        batches.add(batch);
      }
      const entries = files.map((file, index) => {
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
    cancelUpload(id) {
      const controller = active.get(id);
      if (controller) controller.abort();
      else {
        const index = queue.findIndex(entry => entry.id === id);
        if (index >= 0) {
          const [entry] = queue.splice(index, 1);
          if (entry.batch && entry.placement.offset === 0) settleBatch(entry.batch, null);
        }
        updateUpload(id, { status: 'cancelled', progress: 0 });
      }
    },
    retryUpload(id) {
      const upload = snapshot.uploads.find(entry => entry.id === id);
      if (!upload || upload.status !== 'error' || !upload.file || disposed) return;
      const maxFileBytes = options.maxFileBytes;
      if (Number.isSafeInteger(maxFileBytes) && maxFileBytes > 0 && upload.file.size > maxFileBytes) return;
      const next = { ...upload, status: 'queued', error: '', progress: 0 };
      queue.push(next);
      updateUpload(id, { status: 'queued', error: '', progress: 0 });
      pump();
    },
    dismissUploads() {
      setSnapshot({ ...snapshot, uploads: snapshot.uploads.filter(upload => ['queued', 'uploading'].includes(upload.status)) });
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

export function useAttachmentUploads({ actorKey, boardId, namespace, canEdit, maxFileBytes, confirmedAttachments = {}, onCreateFile }) {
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
