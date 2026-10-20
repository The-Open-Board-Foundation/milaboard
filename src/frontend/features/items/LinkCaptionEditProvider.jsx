import { useCallback, useMemo, useRef, useState } from 'react';
import { LinkCaptionEditContext } from './LinkCaptionEditContext.js';

export function LinkCaptionEditProvider({ children }) {
  const sequenceRef = useRef(0);
  const currentContextRef = useRef({ scopeKey: '', selectionKey: '' });
  const [request, setRequest] = useState(null);

  const setContext = useCallback((scopeKey, selectionKey) => {
    const next = {
      scopeKey: typeof scopeKey === 'string' ? scopeKey : '',
      selectionKey: typeof selectionKey === 'string' ? selectionKey : ''
    };
    const current = currentContextRef.current;
    if (current.scopeKey === next.scopeKey && current.selectionKey === next.selectionKey) return;
    currentContextRef.current = next;
    setRequest(active => active && (active.scopeKey !== next.scopeKey || active.selectionKey !== next.selectionKey) ? null : active);
  }, []);
  const getCurrentContext = useCallback(() => currentContextRef.current, []);
  const requestEdit = useCallback(({ scopeKey, selectionKey, presentationKey, action }) => {
    const current = currentContextRef.current;
    if (!scopeKey || !selectionKey || !presentationKey || !['edit', 'finish'].includes(action)
        || scopeKey !== current.scopeKey || selectionKey !== current.selectionKey) return null;
    const next = { id: ++sequenceRef.current, scopeKey, selectionKey, presentationKey, action };
    setRequest(next);
    return next.id;
  }, []);
  const acknowledge = useCallback(id => {
    setRequest(current => current?.id === id ? null : current);
  }, []);
  const value = useMemo(() => ({ request, setContext, getCurrentContext, requestEdit, acknowledge }),
    [request, setContext, getCurrentContext, requestEdit, acknowledge]);

  return <LinkCaptionEditContext.Provider value={value}>{children}</LinkCaptionEditContext.Provider>;
}
