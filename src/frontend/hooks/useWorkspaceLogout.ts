import { useCallback, useLayoutEffect, useRef, useState } from 'react';

interface LogoutOptions {
  logout: () => Promise<boolean>;
  finishActiveEditor: () => Promise<boolean>;
  flushBoard: () => Promise<string>;
  getBoardBlocker: () => string;
  flushSettings: () => Promise<boolean>;
  hasPendingSettings: () => boolean;
  getBlocker: () => string;
}

export function useWorkspaceLogout(options: LogoutOptions) {
  const latest = useRef(options);
  const running = useRef(false);
  const [logoutPending, setLogoutPending] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  useLayoutEffect(() => { latest.current = options; }, [options]);

  const requestLogout = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    setLogoutPending(true);
    setLogoutError('');
    let revoked = false;
    try {
      if (!await latest.current.finishActiveEditor()) {
        throw new Error('Finish the open editor or resolve its draft before logging out.');
      }
      const blocker = latest.current.getBlocker();
      if (blocker) throw new Error(blocker);
      const [boardError, settingsSaved] = await Promise.all([
        latest.current.flushBoard(),
        latest.current.flushSettings()
      ]);
      const lastBlocker = boardError || latest.current.getBoardBlocker() || latest.current.getBlocker();
      if (lastBlocker) throw new Error(lastBlocker);
      if (!settingsSaved || latest.current.hasPendingSettings()) {
        throw new Error('Settings could not be saved. Try logging out again to retry the save.');
      }
      revoked = await latest.current.logout();
    } catch (error) {
      setLogoutError(error instanceof Error ? error.message : 'Could not save your work before logging out.');
    } finally {
      if (!revoked) {
        running.current = false;
        setLogoutPending(false);
      }
    }
  }, []);

  return { requestLogout, logoutPending, logoutError };
}
