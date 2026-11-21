import { useEffect, useId, useRef, useState } from 'react';
import { api } from '../lib/api';
import { uiPx } from '../lib/uiScale';
import { boardNotificationPreferencePath } from '../../shared/api/routes';

const initialState = (boardId: any) => ({ boardId, enabled: null as any, loading: true, saving: false, error: '' });

export default function BoardNotificationPreference({ boardId, onUnauthorized }: any) {
  const labelId = useId();
  const [reloadVersion, setReloadVersion] = useState(0);
  const [state, setState] = useState(() => initialState(boardId));
  const generationRef = useRef(0);
  const requestControllerRef = useRef<any>(null);
  const currentState = state.boardId === boardId ? state : initialState(boardId);

  useEffect(() => {
    const generation = ++generationRef.current;
    const controller = new AbortController();
    requestControllerRef.current?.abort();
    requestControllerRef.current = controller;
    let active = true;
    setState(initialState(boardId));

    api.get(boardNotificationPreferencePath(boardId), { signal: controller.signal })
      .then(result => {
        if (!active || generation !== generationRef.current) return;
        if (typeof result?.enabled !== 'boolean') throw new Error('The server returned an invalid setting.');
        setState({ boardId, enabled: result.enabled, loading: false, saving: false, error: '' });
      })
      .catch(error => {
        if (!active || controller.signal.aborted || generation !== generationRef.current) return;
        if (error.status === 401) onUnauthorized?.();
        setState({ boardId, enabled: null, loading: false, saving: false, error: `Could not load this notification setting. ${error.message}` });
      });

    return () => {
      active = false;
      if (generation === generationRef.current) generationRef.current += 1;
      requestControllerRef.current?.abort();
    };
  }, [boardId, onUnauthorized, reloadVersion]);

  const updatePreference = async () => {
    if (currentState.loading || currentState.saving || typeof currentState.enabled !== 'boolean') return;
    const enabled = !currentState.enabled;
    const generation = generationRef.current;
    const controller = new AbortController();
    requestControllerRef.current?.abort();
    requestControllerRef.current = controller;
    setState(previous => previous.boardId === boardId ? { ...previous, saving: true, error: '' } : previous);

    try {
      const result = await api.put(boardNotificationPreferencePath(boardId), { enabled }, { signal: controller.signal });
      if (controller.signal.aborted || generation !== generationRef.current) return;
      if (typeof result?.enabled !== 'boolean') throw new Error('The server returned an invalid setting.');
      setState(previous => previous.boardId === boardId
        ? { ...previous, enabled: result.enabled, saving: false, error: '' }
        : previous);
    } catch (error: any) {
      if (controller.signal.aborted || generation !== generationRef.current) return;
      if (error.status === 401) onUnauthorized?.();
      setState(previous => previous.boardId === boardId
        ? { ...previous, saving: false, error: `Could not save this notification setting. ${error.message}` }
        : previous);
    }
  };

  const busy = currentState.loading || currentState.saving || typeof currentState.enabled !== 'boolean';
  const trackColor = currentState.enabled ? 'var(--mila-success)' : 'var(--mila-toggle-off)';

  return <div className="mt-auto flex w-max max-w-full shrink-0 flex-col items-start gap-1 pt-6">
    <button
      type="button"
      role="switch"
      aria-labelledby={labelId}
      aria-checked={currentState.enabled === true}
      aria-busy={currentState.loading || currentState.saving}
      disabled={busy}
      onClick={updatePreference}
      className="relative flex min-h-5 w-max max-w-full items-center p-0 text-left disabled:cursor-wait focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      style={{ gap: uiPx(10), color: 'var(--mila-text-muted-ink)', fontSize: uiPx(13), lineHeight: uiPx(16) }}
    >
      <span aria-hidden="true" className="relative block shrink-0" style={{ width: uiPx(30), height: uiPx(16) }}>
        <span className="absolute left-0 top-1/2 block -translate-y-1/2 rounded-full transition-colors duration-fast" style={{ width: uiPx(30), height: uiPx(16), backgroundColor: trackColor }} />
        <span className="absolute top-1/2 block -translate-y-1/2 rounded-full bg-white transition-[left] duration-fast" style={{ width: uiPx(12), height: uiPx(12), left: currentState.enabled ? uiPx(16) : uiPx(2) }} />
      </span>
      <span id={labelId}>Notify me when someone edits this board</span>
    </button>
    {currentState.error && <div role="alert" className="flex max-w-full items-start gap-2 text-xs text-danger-text">
      <span>{currentState.error}</span>
      {currentState.enabled === null && <button type="button" className="shrink-0 underline" onClick={() => setReloadVersion(version => version + 1)}>Retry</button>}
    </div>}
  </div>;
}
