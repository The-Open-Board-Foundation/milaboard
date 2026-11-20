import { useSyncExternalStore } from 'react';
import { resolveTaskTimeZone } from '../../../shared/domain/taskDueDate';

let snapshot = {
  minute: Math.floor(Date.now() / 60_000) * 60_000,
  timeZone: resolveTaskTimeZone()
};
let timeout: number | null = null;
const subscribers = new Set<() => void>();

const publish = () => {
  const nextMinute = Math.floor(Date.now() / 60_000) * 60_000;
  const nextZone = resolveTaskTimeZone();
  if (nextMinute === snapshot.minute && nextZone === snapshot.timeZone) return;
  snapshot = { minute: nextMinute, timeZone: nextZone };
  subscribers.forEach(listener => listener());
};

const refresh = () => {
  snapshot = {
    minute: Math.floor(Date.now() / 60_000) * 60_000,
    timeZone: resolveTaskTimeZone()
  };
  subscribers.forEach(listener => listener());
};

const schedule = (): void => {
  if (!subscribers.size || timeout !== null) return;
  const delay = 60_000 - (Date.now() % 60_000) + 20;
  timeout = window.setTimeout(() => {
    timeout = null;
    publish();
    schedule();
  }, delay);
};

function subscribe(listener: () => void) {
  subscribers.add(listener);
  if (subscribers.size === 1) {
    refresh();
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    schedule();
  }
  return () => {
    subscribers.delete(listener);
    if (!subscribers.size) {
      if (timeout !== null) window.clearTimeout(timeout);
      timeout = null;
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    }
  };
}

const getSnapshot = () => snapshot;

export function useTaskDueClock(enabled = true) {
  return useSyncExternalStore(enabled ? subscribe : () => () => {}, getSnapshot, getSnapshot);
}
