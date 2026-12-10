import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';

const STORAGE_PREFIX = 'milaboard:task-reminder-desktop:v1:';
const MENTION_STORAGE_PREFIX = 'milaboard:mention-desktop:v1:';
const SEEN_LIMIT = 300;
const SEEN_AGE_MS = 14 * 24 * 60 * 60 * 1000;

const storageKeyFor = (actorKey: any, type: any) => `${type === 'mention' ? MENTION_STORAGE_PREFIX : STORAGE_PREFIX}${encodeURIComponent(actorKey)}`;
const lockKeyFor = (actorKey: any, type: any) => `milaboard:desktop-alert:claim:v1:${encodeURIComponent(actorKey)}:${type}`;
const notificationKey = (item: any) => `${item.type}:${item.id}`;

function readSeen(key: any, now = Date.now()) {
  try {
    const rows = JSON.parse(window.localStorage.getItem(key) || '[]');
    if (!Array.isArray(rows)) return [];
    return rows.filter(row => Array.isArray(row) && typeof row[0] === 'string'
      && Number.isFinite(row[1]) && now - row[1] < SEEN_AGE_MS).slice(-SEEN_LIMIT);
  } catch { return []; }
}

function writeSeen(key: any, rows: any) {
  try {
    const merged = new Map<any, any>(readSeen(key));
    for (const [id, timestamp] of rows) merged.set(id, timestamp);
    window.localStorage.setItem(key, JSON.stringify([...merged].slice(-SEEN_LIMIT)));
  } catch { /* Browser storage can be disabled or full. In-memory dedupe still applies. */ }
}

const enabledFor = (enabled: any, type: any) => type === 'mention' ? enabled.mention : enabled.reminder;
const titleFor = (type: any) => type === 'mention' ? 'Mention' : 'Task reminder';
const bodyFor = (item: any) => item.type === 'mention'
  ? `${item.actor?.displayName || 'Someone'} mentioned you in ${item.contextType === 'comment' ? 'a comment' : item.contextType === 'task' ? 'a task' : 'an item'}${item.boardTitle ? ` · ${item.boardTitle}` : ''}`
  : [item.taskText || 'Task reminder', item.listTitle ? `in ${item.listTitle}` : '', item.boardTitle || '']
    .filter(Boolean).join(' · ');

const desktopNotificationsAllowed = () => window.isSecureContext && 'Notification' in window
  && window.Notification.permission === 'granted';

const canShowForState = (current: any, actorKey: any, type: any) => Boolean(current)
  && current.actorKey === actorKey && current.settingsLoaded
  && enabledFor(current.enabled, type) && ['ready', 'refreshing'].includes(current.status)
  && desktopNotificationsAllowed();

/** Show new task reminder and mention alerts while the authenticated app is open. */
export function useTaskReminderDesktopNotifications({ actorKey, items, status, firstPageRevision, settingsLoaded,
  reminderEnabled, mentionEnabled, onNavigate, onMarkRead }: any) {
  const stateRef = useRef({ actorKey: null, initialized: false, seen: new Map<any, any>(), firstPageRevision: 0, sessionStartedAt: 0 });
  const mountedRef = useRef(false);
  const latestRef = useRef<any>(null);
  const enabled = useMemo(() => ({ reminder: reminderEnabled, mention: mentionEnabled }), [mentionEnabled, reminderEnabled]);

  useLayoutEffect(() => {
    latestRef.current = { actorKey, items, status, firstPageRevision, settingsLoaded, enabled, onNavigate, onMarkRead };
  }, [actorKey, enabled, firstPageRevision, items, onMarkRead, onNavigate, settingsLoaded, status]);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    if (!actorKey) {
      stateRef.current = { actorKey: null, initialized: false, seen: new Map<any, any>(), firstPageRevision: 0, sessionStartedAt: 0 };
      return;
    }
    if (stateRef.current.actorKey !== actorKey) {
      stateRef.current = { actorKey, initialized: false, seen: new Map<any, any>(), firstPageRevision: 0, sessionStartedAt: Date.now() };
    }
    if (!['ready', 'refreshing'].includes(status) || !settingsLoaded) return;

    const state = stateRef.current;
    const canShow = (item: any, enabledSettings: any) => enabledFor(enabledSettings, item?.type)
      && desktopNotificationsAllowed()
      && item?.unread === true && Number.isFinite(Date.parse(item.updatedAt))
      && Date.parse(item.updatedAt) >= state.sessionStartedAt;
    const processItem = async (item: any) => {
      if (!['task-reminder', 'mention'].includes(item?.type) || typeof item.id !== 'string'
          || state.seen.has(notificationKey(item)) || !canShow(item, enabled)) return;
      const seenKey = notificationKey(item);
      const storageKey = storageKeyFor(actorKey, item.type);
      const show = async () => {
        const current: any = latestRef.current;
        if (!mountedRef.current || !canShowForState(current, actorKey, item.type)) return;
        const currentItem = current.items.find((candidate: any) => candidate?.id === item.id && candidate.type === item.type);
        if (!currentItem || !canShow(currentItem, current.enabled) || stateRef.current.actorKey !== actorKey
            || stateRef.current.seen.has(seenKey)) return;
        const latestStored = new Map<any, any>(readSeen(storageKey));
        if (latestStored.has(item.id)) {
          stateRef.current.seen.set(seenKey, latestStored.get(item.id));
          return;
        }
        latestStored.set(item.id, Date.now());
        writeSeen(storageKey, [...latestStored]);
        stateRef.current.seen.set(seenKey, latestStored.get(item.id));
        try {
          const notification = new window.Notification(titleFor(item.type), {
            body: bodyFor(currentItem).slice(0, 240),
            tag: `milaboard-${item.type}:${currentItem.id}`,
            data: { type: currentItem.type, id: currentItem.id, boardId: currentItem.boardId }
          });
          notification.onclick = () => {
            notification.close();
            const active: any = latestRef.current;
            if (!mountedRef.current || !active || active.actorKey !== actorKey
                || stateRef.current.actorKey !== actorKey) return;
            const clickedItem = active.items.find((candidate: any) => candidate?.id === currentItem.id && candidate.type === currentItem.type)
              || currentItem;
            window.focus();
            void Promise.resolve().then(() => {
              const live: any = latestRef.current;
              if (!mountedRef.current || !live || live.actorKey !== actorKey
                  || stateRef.current.actorKey !== actorKey) return false;
              return live.onNavigate?.(clickedItem);
            }).then(accepted => {
              const live: any = latestRef.current;
              if (accepted && mountedRef.current && live?.actorKey === actorKey
                  && stateRef.current.actorKey === actorKey) return live.onMarkRead?.(clickedItem);
              return undefined;
            }).catch(() => {});
          };
        } catch {
          const seen = new Map<any, any>(readSeen(storageKey));
          seen.delete(item.id);
          try { window.localStorage.setItem(storageKey, JSON.stringify([...seen])); } catch { /* Storage can be unavailable. */ }
          stateRef.current.seen.delete(seenKey);
        }
      };

      const locks = window.navigator?.locks;
      if (typeof locks?.request === 'function') {
        try { await locks.request(lockKeyFor(actorKey, item.type), { mode: 'exclusive' }, show); }
        catch { /* A failed lock request does not send an unclaimed alert. */ }
      } else await show();
    };

    const now = Date.now();
    if (!state.initialized) {
      for (const type of ['task-reminder', 'mention']) {
        for (const [id, timestamp] of readSeen(storageKeyFor(actorKey, type), now)) {
          state.seen.set(`${type}:${id}`, timestamp);
        }
      }
      for (const item of items) void processItem(item);
      state.firstPageRevision = firstPageRevision;
      state.initialized = true;
      return;
    }
    if (firstPageRevision === state.firstPageRevision) return;
    state.firstPageRevision = firstPageRevision;
    for (const item of items) void processItem(item);
    const currentTime = Date.now();
    state.seen = new Map<any, any>([...state.seen].filter(([, timestamp]) => currentTime - timestamp < SEEN_AGE_MS).slice(-SEEN_LIMIT));
  }, [actorKey, enabled, firstPageRevision, items, settingsLoaded, status]);
}
