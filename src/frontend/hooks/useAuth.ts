import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { authFromPayload } from '../lib/authPayload';
import { authLogoutPath, authMePath } from '../../shared/api/routes';

// authState: null = checking, false = not logged in, { username } = logged in
export function useAuth() {
  const [authState, setStoredAuthState] = useState<any>(null);
  const [authError, setAuthError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const requestId = useRef(0);

  const setAuthState = useCallback((next: any) => {
    requestId.current += 1;
    setStoredAuthState(next);
    setAuthError('');
  }, []);

  const retryAuth = useCallback(() => {
    requestId.current += 1;
    setStoredAuthState(null);
    setAuthError('');
    setAttempt(value => value + 1);
  }, []);

  useEffect(() => {
    const id = ++requestId.current;
    const controller = new AbortController();
    api.get(authMePath, { signal: controller.signal })
      .then(data => {
        if (requestId.current !== id) return;
        setStoredAuthState(authFromPayload(data));
        setAuthError('');
      })
      .catch(error => {
        if (requestId.current !== id || controller.signal.aborted) return;
        if (error.status === 401) {
          setStoredAuthState(false);
          setAuthError('');
        } else {
          setStoredAuthState(null);
          setAuthError(error.message || 'Could not check your sign-in. Try again.');
        }
      });
    return () => { controller.abort(); };
  }, [attempt]);

  const logout = useCallback(async () => {
    setAuthError('');
    try {
      await api.post(authLogoutPath);
      window.location.href = '/';
      return true;
    } catch (error: any) {
      setAuthError(error.message || 'Could not log out. Try again.');
      return false;
    }
  }, []);

  return { authState, setAuthState, logout, retryAuth, authError };
}
