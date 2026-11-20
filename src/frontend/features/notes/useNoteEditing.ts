import { useContext, useEffect, useState } from 'react';
import { NoteEditingContext, type NoteEditingValue } from './noteEditingContext';
import type { Editor } from '@tiptap/core';

export function useNoteEditing(): NoteEditingValue {
  const context = useContext(NoteEditingContext);
  if (!context) throw new Error('useNoteEditing must be used inside NoteEditingProvider.');
  return context;
}

export function useEditorRevision(editor: Editor | null | undefined) {
  const [, setRevision] = useState(0);
  useEffect(() => {
    if (!editor?.on) return undefined;
    const refresh = () => setRevision((revision) => revision + 1);
    editor.on('transaction', refresh);
    editor.on('selectionUpdate', refresh);
    editor.on('focus', refresh);
    editor.on('blur', refresh);
    return () => {
      editor.off('transaction', refresh);
      editor.off('selectionUpdate', refresh);
      editor.off('focus', refresh);
      editor.off('blur', refresh);
    };
  }, [editor]);
}
