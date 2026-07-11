import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';

// authState: null = checking, false = not logged in, { username } = logged in
export function useAuth() {
  const [authState, setAuthState] = useState(null);

  useEffect(() => {
    api.get('/api/auth/me')
      .then((data) => setAuthState({ username: data.username, firstName: data.firstName, lastName: data.lastName, email: data.email, settings: data.settings, homeBoardId: data.homeBoardId }))
      .catch(() => setAuthState(false));
  }, []);

  const logout = async () => {
    try {
      await api.post('/api/auth/logout');
    } finally {
      // Full page reload clears all React state, preventing stale board data
      // from one account bleeding into the next session.
      window.location.href = '/';
    }
  };

  return { authState, setAuthState, logout };
}
