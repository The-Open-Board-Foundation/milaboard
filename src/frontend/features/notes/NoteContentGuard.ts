import { Extension } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';
import { validateNoteContent } from '../../../shared/domain/noteContent';
import type { NoteNode } from './noteTypes';

/** Reject a document-changing transaction before invalid data can reach saves. */
export const NoteContentGuard = Extension.create<{
  onValidationError: (error: string | null) => void;
  validateContent: (doc: NoteNode) => string | null;
}>({
  name: 'noteContentGuard',
  addOptions() {
    return { onValidationError: () => {}, validateContent: validateNoteContent };
  },
  addProseMirrorPlugins() {
    const report = this.options.onValidationError;
    const validate = this.options.validateContent;
    return [new Plugin({
      filterTransaction(transaction) {
        if (!transaction.docChanged) return true;
        const error = validate(transaction.doc.toJSON());
        report(error);
        return error == null;
      }
    })];
  }
});

export const sanitizePastedNoteHTML = (html: any) => {
  if (typeof html !== 'string' || !html || typeof DOMParser === 'undefined') return html;
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  parsed.querySelectorAll('[data-note-mention], [data-mention-user-id], [data-mention-label]')
    .forEach(element => {
      element.removeAttribute('data-note-mention');
      element.removeAttribute('data-mention-user-id');
      element.removeAttribute('data-mention-label');
    });
  parsed.querySelectorAll('code').forEach((element) => {
    for (const name of Array.from(element.classList)) {
      if (!name.startsWith('language-')) continue;
      const language = name.slice('language-'.length);
      const hasControl = [...language].some((character) => {
        const code: any = character.codePointAt(0);
        return code <= 31 || code === 127;
      });
      if (language.length > 64 || hasControl) element.classList.remove(name);
    }
  });
  parsed.querySelectorAll('ol[start]').forEach((element) => {
    const value = Number.parseInt(element.getAttribute('start') || '', 10);
    if (!Number.isSafeInteger(value) || value < 1 || value > 1_000_000) element.removeAttribute('start');
  });
  return parsed.body.innerHTML;
};
