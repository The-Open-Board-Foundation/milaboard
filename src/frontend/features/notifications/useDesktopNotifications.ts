import { useEffect, useLayoutEffect, useRef } from 'react';
import type { DesktopNotificationSettings } from '../../../shared/domain/settings';
import { publishOnce, retainRecentClaims } from './desktopNotificationClaims';
import { DESKTOP_ALERTS, desktopAlertType, desktopNotificationBody, getDesktopNotificationPermission,
  type DesktopAlertType, type DesktopFeedItem } from './desktopNotificationTypes';

const MAX_ALERT_AGE_MS = 5 * 60_000;
const CLOCK_SKEW_MS = 30_000;
const ALERT_TYPES = Object.keys(DESKTOP_ALERTS) as DesktopAlertType[];

type Options = {
  actorKey: string | null;
  items: readonly DesktopFeedItem[];
  status: string;
  settingsLoaded: boolean;
  preferences: DesktopNotificationSettings;
  onNavigate: (item: DesktopFeedItem) => Promise<boolean>;
  onMarkRead: (item: DesktopFeedItem) => unknown;
};

function newSession(actorKey: string) {
  return {
    actorKey,
    armedAt: new Map<DesktopAlertType, number>(),
    pending: new Set<string>(),
    seen: new Map<string, number>(),
    openNotifications: new Map<string, { type: DesktopAlertType; notification: Notification }>()
  };
}

type Session = ReturnType<typeof newSession>;

function closeNotifications(session: Session, type?: DesktopAlertType) {
  for (const [key, entry] of session.openNotifications) {
    if (type !== undefined && entry.type !== type) continue;
    entry.notification.onclick = null;
    entry.notification.close();
    session.openNotifications.delete(key);
  }
}

function updateArmedAlerts(session: Session, options: Options) {
  const allowed = options.settingsLoaded && getDesktopNotificationPermission() === 'granted';
  const now = Date.now();
  for (const type of ALERT_TYPES) {
    if (!allowed || !options.preferences[DESKTOP_ALERTS[type].preference]) {
      if (session.armedAt.delete(type)) closeNotifications(session, type);
    } else if (!session.armedAt.has(type)) {
      session.armedAt.set(type, now);
    }
  }
}

function canPublish(session: Session, item: DesktopFeedItem, type: DesktopAlertType) {
  const armedAt = session.armedAt.get(type);
  if (armedAt === undefined || item.unread !== true || !item.id || !item.boardId || !Number.isSafeInteger(item.version) || item.version < 1) return false;
  const updatedAt = Date.parse(item.updatedAt);
  const age = Date.now() - updatedAt;
  return updatedAt > armedAt && age >= -CLOCK_SKEW_MS && age <= MAX_ALERT_AGE_MS;
}

const claimId = (item: DesktopFeedItem, type: DesktopAlertType) => type === 'board-change'
  ? `${item.id}:${item.version}` : item.id;

export function useDesktopNotifications(options: Options) {
  const latest = useRef(options);
  const active = useRef<Session | null>(null);
  const { actorKey, items, preferences, status } = options;

  useLayoutEffect(() => {
    latest.current = options;
    if (active.current?.actorKey !== actorKey) {
      if (active.current) closeNotifications(active.current);
      active.current = actorKey ? newSession(actorKey) : null;
    }
    if (active.current) updateArmedAlerts(active.current, options);
  });

  useLayoutEffect(() => {
    const updatePermission = () => {
      if (active.current) updateArmedAlerts(active.current, latest.current);
    };
    window.addEventListener('focus', updatePermission);
    document.addEventListener('visibilitychange', updatePermission);
    return () => {
      window.removeEventListener('focus', updatePermission);
      document.removeEventListener('visibilitychange', updatePermission);
      if (active.current) closeNotifications(active.current);
      active.current = null;
    };
  }, []);

  useEffect(() => {
    const session = active.current;
    if (!session || status !== 'ready') return;
    session.seen = new Map(retainRecentClaims([...session.seen]));

    const currentItem = (item: DesktopFeedItem, type: DesktopAlertType) =>
      latest.current.items.find(candidate => candidate.id === item.id && desktopAlertType(candidate) === type);

    const queueAlert = (item: DesktopFeedItem, type: DesktopAlertType) => {
      const id = claimId(item, type);
      const key = `${type}:${id}`;
      if (session.pending.has(key) || session.seen.has(key)) return;
      session.pending.add(key);

      const publish = () => {
        if (active.current !== session || latest.current.status !== 'ready') return false;
        updateArmedAlerts(session, latest.current);
        const current = currentItem(item, type);
        if (!current || claimId(current, type) !== id || !canPublish(session, current, type)) return false;

        try {
          const tag = `milaboard:${encodeURIComponent(session.actorKey)}:${type}:${current.id}`;
          const notification = new window.Notification(DESKTOP_ALERTS[type].title, {
            body: desktopNotificationBody(current, type).slice(0, 240),
            tag
          });
          session.openNotifications.set(tag, { type, notification });
          notification.onclose = () => {
            if (session.openNotifications.get(tag)?.notification === notification) session.openNotifications.delete(tag);
          };
          notification.onclick = () => {
            notification.close();
            if (active.current !== session) return;
            window.focus();
            void Promise.resolve().then(() => active.current === session && latest.current.onNavigate(current))
              // A newer change to the same board remains unread.
              .then(accepted => { if (accepted && active.current === session) return latest.current.onMarkRead(current); })
              .catch(() => {});
          };
          return true;
        } catch {
          return false;
        }
      };
      void publishOnce(session.actorKey, type, id, publish).then(claimed => {
        if (claimed) session.seen.set(key, Date.now());
      }).finally(() => session.pending.delete(key));
    };

    for (const item of items) {
      const type = desktopAlertType(item);
      if (type && canPublish(session, item, type)) queueAlert(item, type);
    }
  }, [actorKey, items, preferences, status]);
}
