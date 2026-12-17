import { onSaveResume, retryDelay, retryableSave } from '../lib/saveRetry';
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api';
import { DEFAULT_SETTINGS, normalizeSettings } from '../../shared/domain/settings';
import { accountSettingsPath } from '../../shared/api/routes';

const ownerOf = (authState: any) => authState?.homeBoardId || authState?.email || null;
const newQueue = (owner: any, generation: any) => ({ owner, generation, pending: null as any, latest: null as any, running: null as Promise<void> | null, controller: null as any, attempts: 0, error: false });

export function useServerSettings(authState: any, onUnauthorized: any) {
  const owner = ownerOf(authState);
  const normalized = useMemo(() => normalizeSettings(authState?.settings || DEFAULT_SETTINGS), [authState?.settings]);
  const ownerRef = useRef({ owner, generation: 0 });
  const settingsRef = useRef({ owner, value: normalized });
  const queueRef = useRef(newQueue(owner, 0));
  const [state, setState] = useState({ owner, settings: normalized, saveStatus: 'saved', saveError: '' });

  useLayoutEffect(() => {
    if (ownerRef.current.owner !== owner) {
      const generation = ownerRef.current.generation + 1;
      queueRef.current.controller?.abort();
      ownerRef.current = { owner, generation };
      queueRef.current = newQueue(owner, generation);
      settingsRef.current = { owner, value: normalized };
      setState({ owner, settings: normalized, saveStatus: 'saved', saveError: '' });
      return;
    }
    if (authState?.settings && settingsRef.current.owner === owner && !queueRef.current.latest) {
      settingsRef.current = { owner, value: normalized };
      setState(current => current.owner === owner
        ? { ...current, settings: normalized }
        : { owner, settings: normalized, saveStatus: 'saved', saveError: '' });
    }
  }, [owner, authState?.settings, normalized]);

  const runQueue = useCallback((queue: ReturnType<typeof newQueue>) => {
    if (queue.running) return queue.running;
    queue.running = (async () => {
      while (queue.pending) {
        const job = queue.pending;
        queue.pending = null;
        const token = ownerRef.current;
        if (token.owner !== job.owner || token.generation !== job.generation
          || queueRef.current !== queue) break;
        const controller = new AbortController();
        queue.controller = controller;
        try {
          await api.put(accountSettingsPath, { settings: job.settings }, { signal: controller.signal });
          if (ownerRef.current.owner !== job.owner || ownerRef.current.generation !== job.generation
            || queueRef.current !== queue) break;
          setState(current => current.owner === job.owner
            ? { ...current, saveStatus: queue.pending ? 'saving' : 'saved', saveError: '' }
            : current);
          queue.error = false;
          queue.attempts = 0;
          if (!queue.pending) queue.latest = null;
        } catch (error: any) {
          if (ownerRef.current.owner !== job.owner || ownerRef.current.generation !== job.generation
            || queueRef.current !== queue) break;
          queue.pending ||= queue.latest;
          queue.error = true;
          if (error.status === 401) onUnauthorized?.();
          setState(current => current.owner === job.owner
            ? { ...current, saveStatus: retryableSave(error.status) ? 'waiting' : 'error', saveError: error.message || 'Settings could not be saved.' }
            : current);
          return;
        } finally {
          if (queue.controller === controller) queue.controller = null;
        }
      }
    })().finally(() => {
      queue.running = null;
      if (queueRef.current === queue && queue.pending && !queue.error) void runQueue(queue);
    });
    return queue.running;
  }, [onUnauthorized]);

  const saveSettings = useCallback((nextOrUpdater: any) => {
    const token = ownerRef.current;
    if (!token.owner || token.owner !== owner) return;
    const current = settingsRef.current.owner === owner ? settingsRef.current.value : normalized;
    const next = typeof nextOrUpdater === 'function' ? nextOrUpdater(current) : nextOrUpdater;
    const value = normalizeSettings(next);
    settingsRef.current = { owner, value };
    const queue = queueRef.current;
    if (queue.owner !== owner || queue.generation !== token.generation) return;
    const job = { owner, generation: token.generation, settings: value };
    queue.latest = job;
    queue.pending = job;
    queue.error = false;
    setState(previous => previous.owner === owner
      ? { ...previous, settings: value, saveStatus: 'saving', saveError: '' }
      : { owner, settings: value, saveStatus: 'saving', saveError: '' });
    void runQueue(queue);
  }, [owner, normalized, runQueue]);

  const retrySave = useCallback(() => {
    const token = ownerRef.current;
    const queue = queueRef.current;
    if (!token.owner || token.owner !== owner || queue.owner !== owner || !queue.latest) return;
    queue.pending = queue.latest;
    queue.error = false;
    setState(current => current.owner === owner ? { ...current, saveStatus: 'saving', saveError: '' } : current);
    void runQueue(queue);
  }, [owner, runQueue]);

  useLayoutEffect(() => {
    const queue = queueRef.current;
    if (state.owner !== owner || state.saveStatus !== 'waiting') return;
    const resume = () => {
      if (queueRef.current === queue && queue.error && !queue.running) retrySave();
    };
    const timer = setTimeout(resume, retryDelay(queue.attempts++));
    const unsubscribe = onSaveResume(resume);
    return () => { clearTimeout(timer); unsubscribe(); };
  }, [owner, state, retrySave]);

  const flushSettings = useCallback(async () => {
    const queue = queueRef.current;
    if (!owner || queue.owner !== owner) return false;
    do {
      if (queue.running) await queue.running;
      else if (queue.pending) await runQueue(queue);
      if (queueRef.current !== queue || queue.error) return false;
    } while (queue.pending || queue.running);
    return true;
  }, [owner, runQueue]);

  const currentState = state.owner === owner ? state : { owner, settings: normalized, saveStatus: 'saved', saveError: '' };
  return {
    settings: currentState.settings,
    saveSettings,
    saveStatus: currentState.saveStatus,
    saveError: currentState.saveError,
    retrySave,
    flushSettings,
    hasPendingSettings: () => Boolean(queueRef.current.latest || queueRef.current.running)
  };
}
