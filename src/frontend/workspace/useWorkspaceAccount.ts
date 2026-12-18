import { useCallback } from 'react';
import { api } from '../lib/api';
import { accountPath, accountProfilePath } from '../../shared/api/routes';

interface WorkspaceAccountOptions {
  authState: any;
  setAuthState: any;
}

export function useWorkspaceAccount({
  authState, setAuthState
}: WorkspaceAccountOptions) {
  function getAccountName() {
    return authState && [authState.firstName, authState.lastName]
      .filter(Boolean)
      .join(' ');
  }
  const accountName = getAccountName();
  const updateAccount = useCallback(async (changes: any) => {
    const profile = await api.put(accountProfilePath, changes);
    setAuthState((current: any) => ({ ...current, ...profile }));
    return profile;
  }, [setAuthState]);
  const deleteAccount = useCallback(async ({ email, currentPassword }: any) => {
    await api.delete(accountPath, { email, currentPassword });
    // Reloading discards all in-memory board/settings state after the server
    // has removed the account and cleared its session cookie.
    window.location.href = '/';
  }, []);

  return {
    accountName, updateAccount, deleteAccount
  };
}
