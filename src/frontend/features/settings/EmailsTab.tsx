import { uiPx } from '../../lib/uiScale';
import { PreferenceRow } from '@the-open-board-foundation/milaboard-design/react';

export default function EmailsTab({
  notifications, updateMentionDesktop, updateReminderDesktop, desktopMentionStatus,
  desktopReminderStatus, desktopReminderPermission
}: any) {
  const unsupported = desktopReminderPermission === 'unsupported';
  const permissionBlocked = desktopReminderPermission === 'denied';
  const rows = [
    { title: 'Mentions', description: 'Alert me when someone mentions me.', checked: notifications.mentionDesktop, onChange: updateMentionDesktop, status: desktopMentionStatus },
    { title: 'Task reminders', description: 'Alert me when a task reminder is due.', checked: notifications.reminderDesktop, onChange: updateReminderDesktop, status: desktopReminderStatus }
  ];

  return (
    <div style={{ maxWidth: uiPx(532) }}>
      <h2 className="font-bold leading-none text-heading" style={{ marginBottom: uiPx(29), fontSize: uiPx(22) }}>
        Emails &amp; notifications
      </h2>
      <section aria-label="Desktop notifications" className="grid gap-3">
        <h3 className="text-ui-lg font-bold text-label">Desktop notifications</h3>
        <p className="text-ui-sm text-body">
          {unsupported ? 'This browser or connection does not support desktop notifications.'
            : 'Desktop alerts appear while Milaboard is open. Your browser must allow notifications.'}
        </p>
        {!unsupported && rows.map(({ title, description, checked, onChange, status }) => (
          <div key={title}>
            <PreferenceRow title={title} description={description} checked={Boolean(checked)} onCheckedChange={onChange} variant="success" />
            {status && <p className="mt-1 text-ui-sm text-body" role="status">{status}</p>}
          </div>
        ))}
        {permissionBlocked && <p className="text-ui-sm text-body">Notifications are blocked in your browser settings.</p>}
      </section>
      <section aria-label="Email notifications" className="mt-6 grid gap-2">
        <h3 className="text-ui-lg font-bold text-label">Email notifications</h3>
        <p className="text-ui-sm text-body">This app does not send email alerts for board activity, reminders, summaries, or product news. Invitation and account emails require a server with email delivery configured.</p>
      </section>
    </div>
  );
}
