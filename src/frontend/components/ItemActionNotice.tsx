import { Toast } from '@the-open-board-foundation/milaboard-design/react';

export default function ItemActionNotice({ notice, onDismiss }: any) {
  if (!notice) return null;
  const { message, url } = typeof notice === 'string' ? { message: notice, url: null } : notice;
  return (
    <Toast
      open
      message={message}
      copyValue={url ?? undefined}
      onDismiss={onDismiss}
      portal={false}
    />
  );
}
