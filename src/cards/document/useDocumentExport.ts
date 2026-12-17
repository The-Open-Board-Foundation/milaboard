import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getDocumentContent } from '../../shared/domain/documentContent';
import type { ToolItem } from '../../frontend/tools/cardConfiguration';

interface DocumentExportOptions {
  item: ToolItem | null | undefined;
  scopeKey: string;
  status: string;
  error: string;
  readOnly: boolean;
  finishActiveEditor: (scope?: string | null) => Promise<boolean>;
}

interface DocumentExportState extends DocumentExportOptions {
  signature: string | null;
  lifecycle: string;
}

function documentSignature({ item, scopeKey, status, error, readOnly }: Omit<DocumentExportOptions, 'finishActiveEditor'>) {
  try {
    return JSON.stringify([scopeKey, item?.id, item?.type, item?.data, status, error, readOnly]);
  } catch {
    return null;
  }
}

function lifecycleSignature({ item, scopeKey, status, error, readOnly }: Omit<DocumentExportOptions, 'finishActiveEditor'>) {
  return JSON.stringify([scopeKey, item?.id, item?.type, status, error, readOnly]);
}

type ExportState = Omit<DocumentExportState, 'finishActiveEditor'>;

function exportableDocumentData(state: ExportState | null) {
  return state?.status === 'open' && !state.error && state.item?.type === 'document' ? state.item.data : null;
}

function readExportSnapshot(state: ExportState | null) {
  const data = exportableDocumentData(state);
  if (!state || !data) throw new Error('This document is not available for export. Try again when it has loaded.');
  const content = getDocumentContent(data);
  if (!content) throw new Error('This document has no valid content to export.');
  const title = typeof data.title === 'string' && data.title.trim() ? data.title.trim() : 'New Document';
  return { document: structuredClone({ title, content }), signature: state.signature };
}

function canStartExport(state: ExportState | null): state is ExportState {
  const data = exportableDocumentData(state);
  return Boolean(data && getDocumentContent(data) && typeof state?.signature === 'string');
}

function validateExportResult(result: Awaited<ReturnType<typeof import('../../frontend/features/exports/documentExport').createDocumentExport>>) {
  if (!(result?.blob instanceof Blob) || !result.filename) {
    throw new Error('The export did not produce a downloadable file. Try again.');
  }
}

function documentExportError(caught: unknown) {
  const error = caught && typeof caught === 'object' ? caught : null;
  if (error && 'name' in error && error.name === 'AbortError') return null;
  const message = error && 'message' in error && typeof error.message === 'string' ? error.message : '';
  return message || 'Could not export this document. Try again.';
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function useDocumentExport({ item, scopeKey, status, error, readOnly, finishActiveEditor }: DocumentExportOptions) {
  const [busyState, setBusyState] = useState<{ lifecycle: string; phase?: string } | null>(null);
  const [errorState, setErrorState] = useState<{ lifecycle: string; message: string } | null>(null);
  const currentRef = useRef<Omit<DocumentExportState, 'finishActiveEditor'> | null>(null);
  const generationRef = useRef(0);
  const mountedRef = useRef(true);
  const busyRef = useRef(false);
  const signature = documentSignature({ item, scopeKey, status, error, readOnly });
  const lifecycle = lifecycleSignature({ item, scopeKey, status, error, readOnly });
  useLayoutEffect(() => {
    currentRef.current = { item, scopeKey, status, error, readOnly, signature, lifecycle };
  }, [item, scopeKey, status, error, readOnly, signature, lifecycle]);

  const cancel = useCallback(() => {
    generationRef.current += 1;
    busyRef.current = false;
    if (mountedRef.current) setBusyState(null);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      generationRef.current += 1;
      busyRef.current = false;
    };
  }, []);

  useEffect(() => {
    generationRef.current += 1;
    busyRef.current = false;
  }, [lifecycle]);

  const busy = busyState?.lifecycle === lifecycle;
  const busyPhase = busy ? busyState.phase || '' : '';
  const errorMessage = errorState?.lifecycle === lifecycle ? errorState.message : '';
  const exportDocument = useCallback(async (format: string) => {
    if (busyRef.current) return false;
    const initial = currentRef.current;
    if (!canStartExport(initial)) {
      setErrorState({ lifecycle, message: 'This document is not ready to export. Try again when it has loaded.' });
      return false;
    }
    if (!['pdf', 'docx', 'markdown', 'text'].includes(format)) {
      setErrorState({ lifecycle, message: 'Choose a supported export format.' });
      return false;
    }

    const generation = ++generationRef.current;
    const snapshotLifecycle = initial.lifecycle;
    let snapshotSignature: string | null = null;
    const isLifecycleCurrent = () => mountedRef.current
      && generationRef.current === generation
      && currentRef.current?.lifecycle === snapshotLifecycle;
    const isCurrent = () => isLifecycleCurrent()
      && (snapshotSignature === null || currentRef.current?.signature === snapshotSignature);
    const clearBusy = () => {
      if (generationRef.current === generation && mountedRef.current) {
        busyRef.current = false;
        setBusyState(null);
      }
    };
    busyRef.current = true;
    setBusyState({ lifecycle });
    setErrorState(null);
    try {
      if ((await finishActiveEditor?.(initial.scopeKey || null)) === false) {
        throw new Error('Finish the current edit before exporting. Your draft is still open.');
      }
      if (!isCurrent()) return false;

      // Let the editor commit its final title and body before taking the snapshot.
      await Promise.resolve();
      await new Promise(resolve => window.requestAnimationFrame(resolve));
      if (!isCurrent()) return false;
      const latest = currentRef.current;
      const snapshot = readExportSnapshot(latest);
      snapshotSignature = snapshot.signature;

      const { createDocumentExport } = await import('../../frontend/features/exports/documentExport');
      if (!isCurrent()) return false;
      const result = await createDocumentExport(snapshot.document, format);
      if (!isCurrent()) return false;
      validateExportResult(result);
      setBusyState({ lifecycle, phase: 'downloading' });
      await new Promise(resolve => window.requestAnimationFrame(resolve));
      if (!isCurrent()) return false;
      downloadBlob(result.blob, result.filename);
      return true;
    } catch (caught: unknown) {
      if (isCurrent()) {
        const message = documentExportError(caught);
        if (message) setErrorState({ lifecycle, message });
      }
      return false;
    } finally {
      clearBusy();
    }
  }, [finishActiveEditor, lifecycle]);

  return { exportDocument, busy, busyPhase, error: errorMessage, dismissError: () => setErrorState(null), cancel };
}
