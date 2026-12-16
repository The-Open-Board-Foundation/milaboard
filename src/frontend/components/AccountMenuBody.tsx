import { useEffect } from 'react';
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
  onClose
}: any) {
  const displayName = accountName || username || userSettings?.name || 'Milaboard User';
  const email = accountEmail || userSettings?.email || (username ? `${username}@milaboard.local` : '');
  const photo = useProfilePhoto(userId);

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
      <DesignAccountMenu
        floating
        className="z-float-top"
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
    </>
  );
}
