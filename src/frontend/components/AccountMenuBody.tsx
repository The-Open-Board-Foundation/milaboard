import { usePopupPosition } from '../hooks/usePopupPosition';
import { useEffect, useRef, useState } from 'react';
import { accountAdminPanelPath } from '../../shared/api/routes';
import { api } from '../lib/api';
import { AccountMenu as DesignAccountMenu } from '@the-open-board-foundation/milaboard-design/react';
import { useProfilePhoto } from '../features/profile/useProfilePhoto';

export default function AccountMenu({
  userSettings,
  userId,
  username,
  accountName,
  accountEmail,
  onOpenSettings,
  onLogout,
  onClose,
  triggerRef
}: any) {
  const displayName = accountName || username || userSettings?.name || 'Milaboard User';
  const email = accountEmail || userSettings?.email || (username ? `${username}@milaboard.local` : '');
  const photo = useProfilePhoto(userId);
  const [panel, setPanel] = useState<{ userId: string; url: string } | null>(null);
  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    api.get(accountAdminPanelPath, { signal: controller.signal, cache: 'no-store' })
      .then(data => {
        if (!controller.signal.aborted && data?.url) setPanel({ userId, url: data.url });
      })
      .catch(() => { /* Keep the menu available when the panel cannot be reached. */ });
    return () => controller.abort();
  }, [userId]);
  const menuRef = useRef<HTMLDivElement>(null);
  usePopupPosition({ anchorRef: triggerRef, popupRef: menuRef, placement: 'bottom-end', gap: 3, stayBelowAnchor: true, viewportEndOffset: 8, y: 47 });


  return (
    <>
      <div className="fixed inset-0 z-float" aria-hidden="true" onPointerDown={() => onClose({ restoreFocus: false })} />
      <div ref={menuRef} className="mila-account-menu-floating z-float-top"
        style={{ width: 'min(360px, var(--mila-popup-max-width, calc(100vw - 16px)))' }}>
        <DesignAccountMenu className="max-h-[var(--mila-popup-max-height,calc(100dvh-55px))] overflow-y-auto"
          name={displayName}
          email={email || undefined}
          avatarSrc={photo.photoUrl}
          avatarEmoji={userSettings?.avatarEmoji}
          avatarColor={userSettings?.avatarColor}
          actions={[
            { label: 'Settings', onClick: () => onOpenSettings('account') },
            ...(panel && panel.userId === userId ? [{
              label: 'Admin panel',
              onClick: () => {
                window.open(panel.url, '_blank', 'noopener,noreferrer');
                onClose({ restoreFocus: true });
              }
            }] : []),
            { label: 'Log out', onClick: onLogout }
          ]}
          onUploadPhoto={photo.metadata ? (file) => { void photo.upload(file); } : undefined}
          onRemovePhoto={photo.metadata?.hasPhoto ? () => { void photo.remove(); } : undefined}
          hasPhoto={Boolean(photo.metadata?.hasPhoto)}
          photoBusy={Boolean(photo.busy)}
          error={photo.error || undefined}
          onRetry={!photo.metadata ? () => { void photo.refresh(); } : undefined}
        />
      </div>
    </>
  );
}
