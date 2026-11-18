import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getDocumentContent } from '../../../shared/domain/documentContent';

function documentSignature({ item, scopeKey, status, error, readOnly }: any) {
  try {
    return JSON.stringify([scopeKey, item?.id, item?.type, item?.data, status, error, readOnly]);
  } catch {
    return null;
  }
}

function lifecycleSignature({ item, scopeKey, status, error, readOnly }: any) {
  return JSON.stringify([scopeKey, item?.id, item?.type, status, error, readOnly]);
}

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

export function useDocumentExport({ item, scopeKey, status, error, readOnly, finishActiveEditor }: any) {
  const [busyState, setBusyState] = useState<any>(null);
  const [errorState, setErrorState] = useState<any>(null);
  const currentRef = useRef<any>(null);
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
  const busyPhase = busy ? busyState.phase : '';
  const errorMessage = errorState?.lifecycle === lifecycle ? errorState.message : '';
  const exportDocument = useCallback(async (format: any) => {
    if (busyRef.current) return false;
    const initial: any = currentRef.current;
    const valid = initial?.status === 'open' && !initial.error && initial.item?.type === 'document'
      && initial.item?.data && getDocumentContent(initial.item.data);
    if (!valid || typeof initial.signature !== 'string') {
      setErrorState({ lifecycle, message: 'This document is not ready to export. Try again when it has loaded.' });
      return false;
    }
    if (!['pdf', 'docx', 'markdown', 'text'].includes(format)) {
      setErrorState({ lifecycle, message: 'Choose a supported export format.' });
      return false;
    }

    const generation = ++generationRef.current;
    const snapshotLifecycle = initial.lifecycle;
    let snapshotSignature: any = null;
    const isLifecycleCurrent = () => mountedRef.current
      && generationRef.current === generation
      && currentRef.current?.lifecycle === snapshotLifecycle;
    const isCurrent: any = () => isLifecycleCurrent()
      && (snapshotSignature === null || currentRef.current?.signature === snapshotSignature);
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
      const latest: any = currentRef.current;
      if (latest?.status !== 'open' || latest.error || latest.item?.type !== 'document' || !latest.item?.data) {
        throw new Error('This document is not available for export. Try again when it has loaded.');
      }
      const content = getDocumentContent(latest.item.data);
      if (!content) throw new Error('This document has no valid content to export.');
      const title = typeof latest.item.data.title === 'string' && latest.item.data.title.trim()
        ? latest.item.data.title.trim()
        : 'New Document';
      const snapshot = structuredClone({ title, content });
      snapshotSignature = latest.signature;

      const { createDocumentExport } = await import('../exports/documentExport');
      if (!isCurrent()) return false;
      const result = await createDocumentExport(snapshot, format);
      if (!isCurrent()) return false;
      if (!(result?.blob instanceof Blob) || !result.filename) throw new Error('The export did not produce a downloadable file. Try again.');
      setBusyState({ lifecycle, phase: 'downloading' });
      await new Promise(resolve => window.requestAnimationFrame(resolve));
      if (!isCurrent()) return false;
      downloadBlob(result.blob, result.filename);
      return true;
    } catch (caught: any) {
      if (isCurrent() && caught?.name !== 'AbortError') {
        setErrorState({ lifecycle, message: caught?.message || 'Could not export this document. Try again.' });
      }
      return false;
    } finally {
      if (generationRef.current === generation && mountedRef.current) {
        busyRef.current = false;
        setBusyState(null);
      }
    }
  }, [finishActiveEditor, lifecycle]);

  return { exportDocument, busy, busyPhase, error: errorMessage, dismissError: () => setErrorState(null), cancel };
}
