import { useEffect, useRef, useState } from 'react';
import { useProfilePhoto } from '../features/profile/useProfilePhoto';
import '../features/profile/profile-photo.css';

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
  const initials = displayName.split(/\s+/).filter(Boolean).map((part: any) => part[0]).join('').slice(0, 2).toUpperCase() || 'MU';
  const email = accountEmail || userSettings?.email || (username ? `${username}@milaboard.local` : '');
  const menuRef = useRef<any>(null);
  const fileInputRef = useRef<any>(null);
  const [failedPhotoUrl, setFailedPhotoUrl] = useState<any>(null);
  const photo = useProfilePhoto(userId);

  useEffect(() => {
    menuRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: any) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose({ restoreFocus: true });
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  const selectPhoto = async (event: any) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    try {
      await photo.upload(file);
    } finally {
      input.value = '';
    }
  };

  return (
    <>
      <div className="fixed inset-0 z-float" aria-hidden="true" onPointerDown={() => onClose({ restoreFocus: false })} />
      <div
        ref={menuRef}
        className="profile-photo-menu"
        role="dialog"
        aria-label="Account menu"
        tabIndex={-1}
        onPointerDown={event => event.stopPropagation()}
      >
        <section className="profile-photo-menu__profile" aria-label="Profile">
          <div className="profile-photo-menu__identity">
            <div className="profile-photo-menu__name" title={displayName}>{displayName}</div>
            {email && <div className="profile-photo-menu__email" title={email}>{email}</div>}
            <nav className="profile-photo-menu__links" aria-label="Account actions">
              <button type="button" className="profile-photo-menu__link" onClick={() => onOpenSettings('account')}>Settings</button>
              <button type="button" className="profile-photo-menu__link" onClick={onLogout}>Log out</button>
            </nav>
          </div>
          <div className="profile-photo-menu__photo-tools">
            <div
              className="profile-photo-menu__avatar"
              role="img"
              style={{ background: userSettings?.avatarColor || 'linear-gradient(135deg, var(--mila-c-300) 0%, var(--mila-c-100) 100%)' }}
              aria-label={photo.photoUrl && failedPhotoUrl !== photo.photoUrl ? `${displayName} profile photo` : `${displayName} avatar`}
            >
              {photo.photoUrl && failedPhotoUrl !== photo.photoUrl
                ? <img src={photo.photoUrl} alt="" onError={() => setFailedPhotoUrl(photo.photoUrl)} />
                : <span aria-hidden="true">{userSettings?.avatarEmoji || initials}</span>}
            </div>
            <button
              type="button"
              className="profile-photo-menu__upload"
              onClick={() => fileInputRef.current?.click()}
              disabled={photo.busy || !photo.metadata}
            >
              {photo.busy ? 'Saving…' : 'Upload photo'}
            </button>
            {photo.metadata?.hasPhoto && (
              <button type="button" className="profile-photo-menu__remove" onClick={photo.remove} disabled={photo.busy}>
                Remove photo
              </button>
            )}
            <input
              ref={fileInputRef}
              className="profile-photo-menu__file"
              type="file"
              accept="image/png,image/jpeg,image/gif,image/webp"
              aria-label="Upload profile photo"
              onChange={selectPhoto}
              tabIndex={-1}
            />
          </div>
        </section>
        {photo.error && (
          <p className="profile-photo-menu__error" role="status">
            {photo.error}
            {!photo.metadata && <button type="button" className="profile-photo-menu__retry" onClick={() => photo.refresh()}>Retry</button>}
          </p>
        )}
        {failedPhotoUrl === photo.photoUrl && photo.photoUrl && <p className="profile-photo-menu__error" role="status">Profile photo could not be displayed.</p>}
      </div>
    </>
  );
}
