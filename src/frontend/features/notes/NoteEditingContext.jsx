import { useCallback, useMemo, useRef, useState } from 'react';
import { NoteEditingContext } from './noteEditingContext.js';

const presentationScope = (key) => {
  if (typeof key !== 'string') return null;
  try {
    const parsed = JSON.parse(key);
    return Array.isArray(parsed) && typeof parsed[0] === 'string' ? parsed[0] : null;
  } catch {
    return null;
  }
};

export function NoteEditingProvider({ children }) {
  const [active, setActive] = useState(null);
  const [commentRecoveryRegistrations, setCommentRecoveryRegistrations] = useState([]);
  const [commentRecoverySessions, setCommentRecoverySessions] = useState([]);
  const registrationsRef = useRef(new Map());
  const finishByEditorRef = useRef(new Map());

  const trackEditorFinish = useCallback((editor, result, scope = null) => {
    if (!editor || !result || typeof result.then !== 'function') return result !== false;
    const existing = finishByEditorRef.current.get(editor);
    if (existing) return existing.promise;
    const pending = Promise.resolve(result).then(value => value !== false, () => false);
    const entry = { scope: presentationScope(scope) || scope, promise: pending };
    finishByEditorRef.current.set(editor, entry);
    pending.then(() => {
      if (finishByEditorRef.current.get(editor) === entry) finishByEditorRef.current.delete(editor);
    });
    return pending;
  }, []);

  const finishRegisteredEditor = useCallback((registration) => {
    if (!registration?.editor || typeof registration.onFinish !== 'function') return true;
    const existing = finishByEditorRef.current.get(registration.editor);
    if (existing) return existing.promise;
    try {
      const result = registration.onFinish();
      if (!result || typeof result.then !== 'function') return result !== false;
      return trackEditorFinish(registration.editor, result, registration.scope);
    } catch {
      return false;
    }
  }, [trackEditorFinish]);

  const registerEditor = useCallback((editor, options = {}) => {
    if (!editor) return;
    const registration = {
      editor,
      mode: options.mode || 'note',
      itemPresentationKey: options.itemPresentationKey || null,
      activeRecoveryScopeKey: options.activeRecoveryScopeKey || null,
      scope: presentationScope(options.itemPresentationKey),
      onSetTitle: options.onSetTitle || null,
      titleVisible: options.titleVisible === true,
      onFinish: options.onFinish || null,
      onSetDueDate: options.onSetDueDate || null
    };
    registrationsRef.current.set(editor, registration);
    setCommentRecoveryRegistrations(current => {
      const next = current.filter(entry => entry.editor !== editor);
      return registration.mode === 'comment' ? [...next, registration] : next;
    });
    if (options.activate !== false) setActive(registration);
  }, []);

  const unregisterEditor = useCallback((editor) => {
    const removed = registrationsRef.current.delete(editor);
    if (removed) setCommentRecoveryRegistrations(current => current.filter(entry => entry.editor !== editor));
    setActive((current) => current?.editor === editor ? null : current);
  }, []);

  const isCommentRecoveryScopeComposing = useCallback(scopeKey => {
    return [...registrationsRef.current.values()].some(registration => (
      registration.mode === 'comment'
      && (typeof scopeKey !== 'string' || registration.activeRecoveryScopeKey === scopeKey)
      && registration.editor?.view?.composing === true
    ));
  }, []);

  const registerCommentRecoverySession = useCallback((scopeKey, token, { canWrite = true, boardScope = null, onScopeExitGuard = null } = {}) => {
    if (!token) return () => {};
    const registration = { scopeKey: typeof scopeKey === 'string' ? scopeKey : null, token,
      canWrite: canWrite === true, boardScope: typeof boardScope === 'string' ? boardScope : null,
      onScopeExitGuard: typeof onScopeExitGuard === 'function' ? onScopeExitGuard : null };
    setCommentRecoverySessions(current => {
      const existing = current.find(entry => entry.token === token);
      if (existing?.scopeKey === registration.scopeKey && existing.canWrite === registration.canWrite
          && existing.boardScope === registration.boardScope && existing.onScopeExitGuard === registration.onScopeExitGuard) return current;
      return [...current.filter(entry => entry.token !== token), registration];
    });
    return () => setCommentRecoverySessions(current => current.filter(entry => (
      entry.token !== token || entry.scopeKey !== registration.scopeKey || entry.canWrite !== registration.canWrite
        || entry.boardScope !== registration.boardScope || entry.onScopeExitGuard !== registration.onScopeExitGuard
    )));
  }, []);

  const finishActiveEditor = useCallback(async (scope = null) => {
    const replySessions = commentRecoverySessions.filter(entry => !scope || entry.boardScope === scope);
    for (const entry of replySessions) {
      if (entry.onScopeExitGuard && (await entry.onScopeExitGuard()) === false) return false;
    }
    const alreadyFinishing = [...finishByEditorRef.current.entries()]
      .filter(([, entry]) => !scope || entry.scope === scope);
    const alreadyFinishingEditors = new Set(alreadyFinishing.map(([editor]) => editor));
    for (const [, entry] of alreadyFinishing) {
      if ((await entry.promise) === false) return false;
    }

    const registrations = [...registrationsRef.current.values()]
      .filter(registration => !scope || registration.scope === scope);
    for (const registration of registrations) {
      if (alreadyFinishingEditors.has(registration.editor)
          || registrationsRef.current.get(registration.editor) !== registration) continue;
      if ((await finishRegisteredEditor(registration)) === false) return false;
    }
    return true;
  }, [commentRecoverySessions, finishRegisteredEditor]);

  const value = useMemo(() => ({
    activeEditor: active?.editor || null,
    activeEditorMode: active?.mode || 'note',
    commentRecoveryEditorScopeKeys: commentRecoveryRegistrations.map(registration => registration.activeRecoveryScopeKey),
    commentRecoveryScopeKeys: [
      ...commentRecoveryRegistrations.map(registration => registration.activeRecoveryScopeKey),
      ...commentRecoverySessions.map(registration => registration.scopeKey)
    ],
    commentRecoverySessionScopes: commentRecoverySessions.map(({ scopeKey, canWrite }) => ({ scopeKey, canWrite })),
    hasUnscopedCommentEditor: commentRecoveryRegistrations.some(registration => !registration.activeRecoveryScopeKey)
      || commentRecoverySessions.some(registration => !registration.scopeKey),
    activeEditorActions: {
      onSetTitle: active?.onSetTitle || null,
      titleVisible: active?.titleVisible === true,
      onSetDueDate: active?.onSetDueDate || null,
      itemPresentationKey: active?.itemPresentationKey || null,
      activeRecoveryScopeKey: active?.activeRecoveryScopeKey || null
    },
    finishActiveEditor,
    trackEditorFinish,
    registerEditor,
    unregisterEditor,
    registerCommentRecoverySession,
    isCommentRecoveryScopeComposing
  }), [active, commentRecoveryRegistrations, commentRecoverySessions, finishActiveEditor, trackEditorFinish, registerEditor, registerCommentRecoverySession, unregisterEditor, isCommentRecoveryScopeComposing]);

  return <NoteEditingContext.Provider value={value}>{children}</NoteEditingContext.Provider>;
}
