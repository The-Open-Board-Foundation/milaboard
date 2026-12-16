import { generateJSON } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TaskList } from '@tiptap/extension-task-list';
import { TaskItem } from '@tiptap/extension-task-item';
import OrderedList from '@tiptap/extension-ordered-list';
import {
  NoteCallout,
  NoteCodeBlock,
  NoteHighlight,
  NoteMention,
  NoteParagraphStyle,
  NoteTextAlign,
  NoteTextColor,
  SafeNoteLink
} from './noteEditorExtensions';
import { NoteBoardLink } from './NoteBoardLink';
import { CanvasSearchHighlight } from './CanvasSearchHighlight';
import { sanitizePastedNoteHTML } from './NoteContentGuard';

const NoteOrderedList = OrderedList.extend({
  addAttributes() {
    return {
      start: {
        default: 1,
        parseHTML: element => {
          const value = Number.parseInt(element.getAttribute('start') || '1', 10);
          return Number.isSafeInteger(value) && value > 0 && value <= 1_000_000 ? value : 1;
        }
      }
    };
  }
});

const editorExtensions = [
  StarterKit.configure({
    heading: { levels: [1, 2] },
    orderedList: false,
    link: false,
    horizontalRule: false,
    trailingNode: false
  }),
  NoteOrderedList,
  TaskList,
  TaskItem.configure({ nested: true }),
  NoteParagraphStyle,
  NoteTextAlign,
  NoteCallout,
  NoteTextColor,
  NoteHighlight,
  SafeNoteLink,
  CanvasSearchHighlight
];

export const mentionEditorExtensions = [...editorExtensions, NoteMention];
export const todoEditorExtensions = [...mentionEditorExtensions, NoteBoardLink];
export const noteEditorExtensions = mentionEditorExtensions.map(extension => extension.name === 'noteParagraphStyle'
  ? extension.configure({ toggleCodeBlockShortcuts: true })
  : extension.name === 'callout' ? extension.configure({ typingShortcuts: true, iconPicker: true })
    : extension.name === 'starterKit' ? extension.configure({ codeBlock: false, horizontalRule: true } as any) : extension).concat(NoteCodeBlock, NoteBoardLink);

/** Parse untrusted clipboard HTML with the same schema used by note editors. */
export function parsePastedNoteHTML(html: any) {
  if (typeof html !== 'string' || !html || typeof DOMParser === 'undefined') return null;
  try {
    const sanitized = sanitizePastedNoteHTML(html);
    const parsed = new DOMParser().parseFromString(sanitized, 'text/html');
    parsed.querySelectorAll('[data-board-link], [data-board-id], [data-board-label], [data-board-href]')
      .forEach(element => {
        element.removeAttribute('data-board-link');
        element.removeAttribute('data-board-id');
        element.removeAttribute('data-board-label');
        element.removeAttribute('data-board-href');
      });
    return generateJSON(parsed.body.innerHTML, noteEditorExtensions);
  } catch {
    return null;
  }
}
