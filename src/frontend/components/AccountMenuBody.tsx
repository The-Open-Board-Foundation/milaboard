import { usePopupPosition } from '../hooks/usePopupPosition';
import { useEffect, useRef } from 'react';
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
  const menuRef = useRef<HTMLDivElement>(null);
  usePopupPosition({ anchorRef: triggerRef, popupRef: menuRef, placement: 'bottom-end', gap: 3, stayBelowAnchor: true, viewportEndOffset: 8, y: 47 });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose({ restoreFocus: true });
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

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
