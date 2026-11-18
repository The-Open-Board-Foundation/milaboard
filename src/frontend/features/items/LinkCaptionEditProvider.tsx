import { useCallback, useMemo, useRef, useState } from 'react';
import { LinkCaptionEditContext } from './LinkCaptionEditContext';

export function LinkCaptionEditProvider({ children }: any) {
  const sequenceRef = useRef(0);
  const currentContextRef = useRef({ scopeKey: '', selectionKey: '' });
  const titleEditingRef = useRef<any>(null);
  const [titleEditingKey, setTitleEditingKey] = useState('');
  const [request, setRequest] = useState<any>(null);

  const setContext = useCallback((scopeKey: any, selectionKey: any) => {
    const next = {
      scopeKey: typeof scopeKey === 'string' ? scopeKey : '',
      selectionKey: typeof selectionKey === 'string' ? selectionKey : ''
    };
    const current = currentContextRef.current;
    if (current.scopeKey === next.scopeKey && current.selectionKey === next.selectionKey) return;
    currentContextRef.current = next;
    titleEditingRef.current = null;
    setTitleEditingKey('');
    setRequest((active: any) => active && (active.scopeKey !== next.scopeKey || active.selectionKey !== next.selectionKey) ? null : active);
  }, []);
  const getCurrentContext = useCallback(() => currentContextRef.current, []);
  const setTitleEditing = useCallback((scopeKey: any, selectionKey: any, presentationKey: any, active: any) => {
    const current = currentContextRef.current;
    if (scopeKey !== current.scopeKey || selectionKey !== current.selectionKey || !presentationKey) return;
    const next = active ? `${scopeKey}\u0000${selectionKey}\u0000${presentationKey}` : null;
    if (!active && titleEditingRef.current !== `${scopeKey}\u0000${selectionKey}\u0000${presentationKey}`) return;
    titleEditingRef.current = next;
    setTitleEditingKey(next || '');
  }, []);
  const isTitleEditing = useCallback((scopeKey: any, selectionKey: any) => (
    titleEditingRef.current?.startsWith(`${scopeKey}\u0000${selectionKey}\u0000`) || false
  ), []);
  const requestEdit = useCallback(({ scopeKey, selectionKey, presentationKey, action }: any) => {
    const current = currentContextRef.current;
    if (!scopeKey || !selectionKey || !presentationKey || !['edit', 'finish', 'title-edit'].includes(action)
        || scopeKey !== current.scopeKey || selectionKey !== current.selectionKey) return null;
    const next = { id: ++sequenceRef.current, scopeKey, selectionKey, presentationKey, action };
    setRequest(next);
    return next.id;
  }, []);
  const acknowledge = useCallback((id: any) => {
    setRequest((current: any) => current?.id === id ? null : current);
  }, []);
  const value = useMemo(() => ({ request, setContext, getCurrentContext, setTitleEditing, isTitleEditing, titleEditingKey, requestEdit, acknowledge }),
    [request, setContext, getCurrentContext, setTitleEditing, isTitleEditing, titleEditingKey, requestEdit, acknowledge]);

  return <LinkCaptionEditContext.Provider value={value}>{children}</LinkCaptionEditContext.Provider>;
}
