import { uiPx } from '../../lib/uiScale';
import { NotificationRow } from './SettingsPanelParts';
import { Divider } from '@the-open-board-foundation/milaboard-design/react';

export default function EmailsTab({ notifications, updateNotification, updateMentionDesktop, updateReminderDesktop, desktopMentionStatus, desktopReminderStatus, desktopReminderPermission }: any) { return (
      <div style={{ maxWidth: uiPx(532) }}>
        <h2 className="font-bold leading-none text-heading" style={{ marginBottom: uiPx(29), fontSize: uiPx(22) }}>
          Emails & notifications
        </h2>

        <div style={{ display: 'grid', gridTemplateColumns: `1fr ${uiPx(90)} ${uiPx(74)}`, alignItems: 'center', marginBottom: uiPx(14) }}>
          <div className="text-ui-lg font-bold text-label">We'll notify you when someone...</div>
          <div className="text-center text-ui-sm font-bold text-muted">Desktop</div>
          <div className="text-center text-ui-sm font-bold text-label">Email</div>
        </div>

        <div style={{ display: 'grid', gap: 0 }}>
          <NotificationRow label="Invites you to a new board" desktopKey="inviteDesktop" emailKey="inviteEmail" notifications={notifications} onChangeNotification={updateNotification} />
          <NotificationRow label="Mentions you by name" desktopKey="mentionDesktop" emailKey="mentionEmail" notifications={notifications} onChangeNotification={updateNotification} desktopAvailable onDesktopChange={updateMentionDesktop} />
          <NotificationRow label="Assigns a task to you" desktopKey="taskDesktop" emailKey="taskEmail" notifications={notifications} onChangeNotification={updateNotification} />
          <NotificationRow label="Adds a comment to a board you share" desktopKey="commentDesktop" emailKey="commentEmail" notifications={notifications} onChangeNotification={updateNotification} />
        </div>

        <Divider style={{ margin: `${uiPx(38)} 0 ${uiPx(31)}` }} />

        <div style={{ display: 'grid', gridTemplateColumns: `1fr ${uiPx(90)} ${uiPx(74)}`, alignItems: 'center', marginBottom: uiPx(14) }}>
          <div className="text-ui-lg font-bold text-label">We'll send you...</div>
          <div className="text-center text-ui-sm font-bold text-muted">Desktop</div>
          <div className="text-center text-ui-sm font-bold text-label">Email</div>
        </div>

        <div style={{ display: 'grid', gap: 0 }}>
          <NotificationRow label="Reminders for tasks" desktopKey="reminderDesktop" emailKey="reminderEmail" notifications={notifications} onChangeNotification={updateNotification} desktopAvailable onDesktopChange={updateReminderDesktop} />
          <NotificationRow label="A daily summary of changes in boards you share" desktopKey="summaryDesktop" emailKey="summaryEmail" notifications={notifications} onChangeNotification={updateNotification} />
          <NotificationRow label="Feature announcements, tips & product news" desktopKey="productDesktop" emailKey="productEmail" notifications={notifications} onChangeNotification={updateNotification} />
        </div>

        <p className="mt-4.5 text-ui-sm text-body" role="status" aria-live="polite">
          {desktopMentionStatus || desktopReminderStatus || (notifications.mentionDesktop && desktopReminderPermission === 'granted'
            ? 'Desktop mention alerts are on while Milaboard is open.'
            : notifications.reminderDesktop && desktopReminderPermission === 'granted'
              ? 'Task desktop reminders are on while Milaboard is open.'
              : (notifications.mentionDesktop || notifications.reminderDesktop) && desktopReminderPermission === 'denied'
                ? 'Desktop alerts are enabled here, but browser permission is blocked.'
                : desktopReminderPermission === 'unsupported'
                  ? 'This browser or connection does not support desktop notifications.'
                  : 'Desktop task reminders and mention alerts work while Milaboard is open.')}
        </p>
      </div>
    );
}
