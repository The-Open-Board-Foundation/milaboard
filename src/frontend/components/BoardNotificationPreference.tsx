import { useEffect, useId, useRef, useState } from 'react';
import { api } from '../lib/api';
import { boardNotificationPreferencePath } from '../../shared/api/routes';
import { Button, Switch } from '@the-open-board-foundation/milaboard-design/react';

const initialState = (boardId: any) => ({ boardId, enabled: null as any, loading: true, saving: false, error: '' });

export default function BoardNotificationPreference({ boardId, onUnauthorized, compact = false }: { boardId: string; onUnauthorized?: () => void; compact?: boolean }) {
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
  return <div className={`mt-auto flex w-max max-w-full shrink-0 flex-col items-start gap-1 ${compact ? 'pt-1' : 'pt-6'}`}>
    <Switch
      id={`${labelId}-switch`}
      checked={currentState.enabled === true}
      ariaLabelledBy={labelId}
      aria-busy={currentState.loading || currentState.saving}
      disabled={busy}
      onCheckedChange={updatePreference}
      label={<span id={labelId}>Notify me when someone edits this board</span>}
      className="max-w-full text-left disabled:cursor-wait"
    />
    {currentState.error && <div role="alert" className="flex max-w-full items-start gap-2 text-xs text-danger-text">
      <span>{currentState.error}</span>
      {currentState.enabled === null && <Button type="button" variant="link" size="small" className="shrink-0 underline" onClick={() => setReloadVersion(version => version + 1)}>Retry</Button>}
    </div>}
  </div>;
}
