import type { DesktopNotificationPreference } from '../../../shared/domain/settings';

export const DESKTOP_ALERTS = {
  mention: { preference: 'mentionDesktop', label: 'Mentions', title: 'Mention' },
  'task-assignment': { preference: 'assignmentDesktop', label: 'Task assignments', title: 'Task assignment' },
  'task-reminder': { preference: 'reminderDesktop', label: 'Task reminders', title: 'Task reminder' },
  'board-change': { preference: 'boardChangeDesktop', label: 'Shared board changes', title: 'Board activity' }
} as const satisfies Record<string, { preference: DesktopNotificationPreference; label: string; title: string }>;

export type DesktopAlertType = keyof typeof DESKTOP_ALERTS;

export interface DesktopFeedItem {
  id: string;
  type?: DesktopAlertType;
  boardId: string;
  boardShare?: boolean;
  remoteUrl?: string;
  boardTitle?: string;
  version: number;
  updatedAt: string;
  unread: boolean;
  boardIcon?: string;
  boardColor?: string;
  boardSecondaryColor?: string;
  actor?: { displayName?: string; userId?: string; avatarUrl?: string };
  contextType?: string;
  taskText?: string;
  listTitle?: string;
}

export function desktopAlertType(item: DesktopFeedItem): DesktopAlertType | undefined {
  const type = item?.type ?? 'board-change';
  return Object.hasOwn(DESKTOP_ALERTS, type) ? type : undefined;
}

export function getDesktopNotificationPermission(): NotificationPermission | 'unsupported' {
  return typeof window !== 'undefined' && window.isSecureContext && typeof window.Notification === 'function'
    ? window.Notification.permission : 'unsupported';
}

export function desktopNotificationBody(item: DesktopFeedItem, type: DesktopAlertType) {
  const name = item.actor?.displayName || 'Someone';
  const board = item.boardTitle;
  switch (type) {
    case 'mention': {
      const context = item.contextType === 'comment' ? 'a comment' : item.contextType === 'task' ? 'a task' : 'an item';
      return `${name} mentioned you in ${context}${board ? ` on ${board}` : ''}.`;
    }
    case 'task-assignment':
      return `${name} assigned you a task${board ? ` on ${board}` : ''}.`;
    case 'task-reminder':
      return [item.taskText || 'Task reminder', item.listTitle ? `in ${item.listTitle}` : '', board].filter(Boolean).join(' · ');
    case 'board-change':
      if (item.boardShare) return `${name} shared this board with you`;
      return `${name} changed ${board || 'a shared board'}.`;
  }
}
