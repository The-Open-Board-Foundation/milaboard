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
      scope: presentationScope(options.itemPresentationKey),
      onSetTitle: options.onSetTitle || null,
      titleVisible: options.titleVisible === true,
      onFinish: options.onFinish || null,
      onSetDueDate: options.onSetDueDate || null
    };
    registrationsRef.current.set(editor, registration);
    if (options.activate !== false) setActive(registration);
  }, []);

  const unregisterEditor = useCallback((editor) => {
    registrationsRef.current.delete(editor);
    setActive((current) => current?.editor === editor ? null : current);
  }, []);

  const finishActiveEditor = useCallback(async (scope = null) => {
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
  }, [finishRegisteredEditor]);

  const value = useMemo(() => ({
    activeEditor: active?.editor || null,
    activeEditorMode: active?.mode || 'note',
    activeEditorActions: {
      onSetTitle: active?.onSetTitle || null,
      titleVisible: active?.titleVisible === true,
      onSetDueDate: active?.onSetDueDate || null,
      itemPresentationKey: active?.itemPresentationKey || null
    },
    finishActiveEditor,
    trackEditorFinish,
    registerEditor,
    unregisterEditor
  }), [active, finishActiveEditor, trackEditorFinish, registerEditor, unregisterEditor]);

  return <NoteEditingContext.Provider value={value}>{children}</NoteEditingContext.Provider>;
}
