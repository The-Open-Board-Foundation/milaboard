export default function AccountMenu({ userSettings, username, accountName, accountEmail, onOpenSettings, onLogout, onClose }) {
  const displayName = accountName || username || userSettings.name || 'Milaboard User';
  const initials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <>
      <div className="fixed inset-0 z-[30]" onPointerDown={onClose} />
      <div className="fixed right-[10px] top-[35px] z-[31] w-[360px] rounded-tl-[4px] rounded-tr-[4px] px-[28px] py-[25px]" style={{ backgroundColor: 'var(--mila-account-bg)', color: 'var(--mila-text-primary)', boxShadow: '0 12px 32px var(--mila-account-shadow)' }}>
        <div className="flex items-start justify-between gap-5">
          <div className="min-w-0 pt-[5px]">
            <div className="truncate text-[18px] font-bold" style={{ color: 'var(--mila-account-name)' }}>
              {displayName}
            </div>
            <div className="mt-[7px] truncate text-[13px]" style={{ color: 'var(--mila-account-email)' }}>
              {accountEmail || userSettings.email || `${username || 'user'}@milaboard.local`}
            </div>
            <div className="mt-[20px] flex items-center gap-[28px]">
              <button
                className="text-[13px] font-semibold text-[#ff6a32] hover:text-[#ff855c]"
                onClick={() => onOpenSettings('account')}
              >
                Settings
              </button>
              <button
                className="text-[13px] font-semibold text-[#ff6a32] hover:text-[#ff855c]"
                onClick={onLogout}
              >
                Log out
              </button>
            </div>
          </div>
          <div className="flex w-[78px] shrink-0 flex-col items-center gap-[8px]">
            <div
              className="flex h-[62px] w-[62px] items-center justify-center rounded-full text-[26px] shadow-sm"
              style={{ background: userSettings.avatarColor || 'linear-gradient(135deg, #9ee7f2 0%, #d8fbff 100%)' }}
            >
              {userSettings.avatarEmoji || initials || 'MU'}
            </div>
            <button
              className="text-[13px] text-[#aaa] hover:text-white"
              onClick={() => onOpenSettings('account')}
            >
              Change
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
