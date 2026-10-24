import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { TaskList } from '@tiptap/extension-task-list';
import { TaskItem } from '@tiptap/extension-task-item';
import OrderedList from '@tiptap/extension-ordered-list';
import { Slice } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import { getNoteContent, getNoteText, isPlainTextNoteWithinLimits, validateNoteContent } from '../../../shared/domain/noteContent.js';
import { MAX_ITEM_DATA_BYTES } from '../../../shared/domain/limits.js';
import { createTodoContent, validateTodoContent } from '../../../shared/domain/todoContent.js';
import { MAX_TABLE_METADATA_TEXT_BYTES } from '../../../shared/domain/tableContent.js';
import { getTableCellTextStyle, normalizeTableCellTextStyle } from '../../../shared/domain/tableTextStyle.js';
import { getCalloutIcon } from '../../../shared/domain/noteCallout.js';
import { flattenTaskPasteSlice } from '../todos/taskPaste.js';
import { NoteContentGuard, sanitizePastedNoteHTML } from './NoteContentGuard.js';
import { useNoteEditing } from './useNoteEditing.js';
import { useMentionPicker } from '../mentions/useMentionPicker.jsx';
import { NOTE_CALLOUT_ICON_EVENT, NoteCallout, NoteCodeBlock, NoteHighlight, NoteMention, NoteParagraphStyle, NoteTextAlign, NoteTextColor, SafeNoteLink } from './noteEditorExtensions.js';
import { NoteBoardLink } from './NoteBoardLink.jsx';
import { CANVAS_SEARCH_HIGHLIGHT_KEY, CanvasSearchHighlight } from './CanvasSearchHighlight.js';
import { collectBoardLinkIds, disposeEditorBoardLinkMetadataStore, getEditorBoardLinkMetadataStore } from './boardLinkMetadata.js';
import CalloutIconPicker from './CalloutIconPicker.jsx';

const INTERNAL_NOTE_CLIPBOARD_MIME = 'application/x-milaboard-note-slice+json';
const MENTION_EDITOR_MODES = new Set(['note', 'todo', 'comment']);

const getMeasuredEditorHeight = (element, mode) => {
  if (mode === 'note' && element.closest('.mila-canvas-note')) {
    const height = Number.parseFloat(window.getComputedStyle(element).height);
    if (Number.isFinite(height) && height > 0) return height;
  }
  return element.scrollHeight;
};

const NoteOrderedList = OrderedList.extend({
  addAttributes() {
    return {
      start: {
        default: 1,
        parseHTML: (element) => {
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
const mentionEditorExtensions = [...editorExtensions, NoteMention];
const noteEditorExtensions = mentionEditorExtensions.map(extension => extension.name === 'noteParagraphStyle'
  ? extension.configure({ toggleCodeBlockShortcuts: true })
  : extension.name === 'callout' ? extension.configure({ typingShortcuts: true, iconPicker: true })
    : extension.name === 'starterKit' ? extension.configure({ codeBlock: false, horizontalRule: true }) : extension).concat(NoteCodeBlock, NoteBoardLink);

const tableTitleExtensions = [StarterKit.configure({
  heading: false,
  orderedList: false,
  bulletList: false,
  listItem: false,
  blockquote: false,
  codeBlock: false,
  horizontalRule: false,
  link: false,
  bold: false,
  italic: false,
  strike: false,
  code: false,
  underline: false,
  listKeymap: false,
  trailingNode: false
})];

function createPlainTitleContent(value) {
  const text = typeof value === 'string' ? value.replace(/\r\n?/g, '\n') : '';
  const content = [];
  for (const [index, line] of text.split('\n').entries()) {
    if (index) content.push({ type: 'hardBreak' });
    if (line) content.push({ type: 'text', text: line });
  }
  return { type: 'doc', content: [{ type: 'paragraph', ...(content.length ? { content } : {}) }] };
}

function getPlainTitleText(content) {
  const paragraph = content?.type === 'doc' && Array.isArray(content.content) && content.content.length === 1
    ? content.content[0]
    : null;
  if (paragraph?.type !== 'paragraph' || (paragraph.attrs && Object.keys(paragraph.attrs).length)) return null;
  let value = '';
  for (const node of paragraph.content || []) {
    if (node?.type === 'hardBreak' && !node.attrs) value += '\n';
    else if (node?.type === 'text' && typeof node.text === 'string' && !node.marks && !node.attrs) value += node.text;
    else return null;
  }
  return value;
}

function findCalloutPosition(editor, ordinal) {
  let current = 0;
  let found = null;
  editor.state.doc.descendants((node, position) => {
    if (found !== null) return false;
    if (node.type.name !== 'callout') return true;
    if (current === ordinal) {
      found = position;
      return false;
    }
    current += 1;
    return true;
  });
  return found;
}

function calloutAt(editor, position) {
  return Number.isInteger(position) && editor.state.doc.nodeAt(position)?.type.name === 'callout';
}

function currentEditorValue(editor, mode) {
  const content = editor.getJSON();
  if (mode !== 'table-title') return content;
  const text = getPlainTitleText(content);
  return text !== null && isPlainTextNoteWithinLimits(text)
    && new TextEncoder().encode(text).byteLength <= MAX_TABLE_METADATA_TEXT_BYTES ? text : null;
}

const PASTE_BLOCK_TAGS = /^(ADDRESS|ARTICLE|ASIDE|BLOCKQUOTE|DIV|DL|FIELDSET|FIGURE|H[1-6]|LI|OL|P|PRE|SECTION|TABLE|TR|UL)$/;

function flattenHtmlText(node) {
  if (node.nodeType === 3) return node.nodeValue || '';
  if (node.nodeType !== 1 && node.nodeType !== 9 && node.nodeType !== 11) return '';
  if (node.nodeType === 1 && node.tagName === 'BR') return '\n';
  const children = Array.from(node.childNodes || []);
  let text = '';
  let previousWasBlock = false;
  children.forEach((child, index) => {
    const isBlock = child.nodeType === 1 && PASTE_BLOCK_TAGS.test(child.tagName);
    if (index > 0 && (previousWasBlock || isBlock)) text += '\n';
    text += flattenHtmlText(child);
    previousWasBlock = isBlock;
  });
  return text;
}

function escapeHTML(text) {
  return text.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
}

function titlePasteHTML(html, reportValidationError, rejectedPasteRef) {
  if (typeof html !== 'string' || html.length > MAX_ITEM_DATA_BYTES) {
    rejectedPasteRef.current = true;
    reportValidationError('Pasted title exceeds the allowed size.');
    return '';
  }
  const sanitized = sanitizePastedNoteHTML(html);
  if (typeof DOMParser === 'undefined') return sanitized;
  const text = flattenHtmlText(new DOMParser().parseFromString(sanitized, 'text/html').body);
  if (!isPlainTextNoteWithinLimits(text) || new TextEncoder().encode(text).byteLength > MAX_TABLE_METADATA_TEXT_BYTES) {
    rejectedPasteRef.current = true;
    reportValidationError('Pasted title exceeds the allowed size.');
    return '';
  }
  return `<p>${text.split('\n').map(escapeHTML).join('<br>')}</p>`;
}

function equalJSON(left, right) {
  try { return JSON.stringify(left) === JSON.stringify(right); }
  catch { return false; }
}

function singleParagraphContent(inlineNodes) {
  const content = Array.isArray(inlineNodes) ? inlineNodes.map(node => node.toJSON ? node.toJSON() : node) : [];
  return { type: 'doc', content: [{ type: 'paragraph', ...(content.length ? { content } : {}) }] };
}

function normalizeTaskEditorContent(value) {
  if (!value || value.type !== 'doc' || !Array.isArray(value.content) || value.content.length !== 1) return null;
  const [paragraph] = value.content;
  if (!paragraph || paragraph.type !== 'paragraph' || !Array.isArray(paragraph.content) && paragraph.content !== undefined) return null;
  const attrs = paragraph.attrs;
  if (attrs && (Object.keys(attrs).some(key => !['size', 'textAlign'].includes(key))
      || (attrs.size !== undefined && attrs.size !== 'normal')
      || (attrs.textAlign !== undefined && attrs.textAlign !== null && attrs.textAlign !== 'left'))) return null;
  return singleParagraphContent(paragraph.content || []);
}

function editorHasText(editor) {
  return Boolean(getNoteText({ content: editor?.getJSON?.() }));
}

function isNativeEmptyCaptionDocument(editor) {
  const document = editor?.getJSON?.();
  const paragraph = document?.content?.length === 1 ? document.content[0] : null;
  return document?.type === 'doc' && paragraph?.type === 'paragraph'
    && (!Array.isArray(paragraph.content) || paragraph.content.length === 0);
}

function isNativeEmptyCommentDocument(editor) {
  const content = editor?.state?.doc?.content;
  if (!content || content.childCount === 0) return true;
  if (content.childCount !== 1) return false;
  const paragraph = content.firstChild;
  return paragraph?.type?.name === 'paragraph'
    && paragraph.textContent === ''
    && paragraph.nodeSize <= 2;
}

function selectionContainsMention(slice) {
  let found = false;
  slice?.content?.descendants(node => {
    if (node.type.name === 'mention') found = true;
  });
  return found;
}

function copyMentionSelection(view, event, { canPreserveMention, cut = false }) {
  if (!canPreserveMention || !event.clipboardData) return false;
  const slice = view.state.selection.content();
  if (!selectionContainsMention(slice)) return false;

  try {
    const { dom, text } = view.serializeForClipboard(slice);
    const clipboard = event.clipboardData;
    const payload = JSON.stringify({ version: 1, slice: slice.toJSON() });
    clipboard.clearData();
    clipboard.setData('text/html', dom.innerHTML);
    clipboard.setData('text/plain', text);
    if (new TextEncoder().encode(payload).byteLength <= MAX_ITEM_DATA_BYTES) {
      clipboard.setData(INTERNAL_NOTE_CLIPBOARD_MIME, payload);
    }
    event.preventDefault();
    if (cut && view.editable) {
      view.dispatch(view.state.tr.deleteSelection().scrollIntoView().setMeta('uiEvent', 'cut'));
    }
    return true;
  } catch {
    // Let ProseMirror use its normal clipboard handler if serialization or
    // clipboard access fails.
    return false;
  }
}

/** @returns {[any, any] | null} */
function splitTaskAtSelection(editor) {
  const { $from, $to } = editor.state.selection;
  if ($from.parent.type.name !== 'paragraph' || $from.parent !== $to.parent) return null;
  return [
    singleParagraphContent($from.parent.cut(0, $from.parentOffset).content.content),
    singleParagraphContent($from.parent.cut($to.parentOffset).content.content)
  ];
}

/** @param {{data?: any, content?: any, value?: any, placeholder?: string, mode?: 'note'|'todo'|'comment'|'table'|'table-title'|'table-caption', editable?: boolean, itemPresentationKey?: string, searchQuery?: string|null, searchMode?: 'phrase'|'word', onChange?: (content: any, height?: number, reason?: 'document'|'measure') => void, onFinish?: () => void, onEscape?: () => void, onSubmit?: () => void, onNavigateCell?: (direction: number) => void, onEmptyBackspace?: () => boolean|void, emptyBackspaceBehavior?: 'native-caption'|'native-comment', initialInput?: {sessionId: number, chunks: Array<{sequence: number, text?: string, backspace?: boolean}>}|null, onInitialInputConsumed?: (sessionId: number, sequence: number) => void, onEmptyEnter?: () => void, onSplit?: (before: any, after: any) => void, onIndent?: () => void, onOutdent?: () => void, onSetTitle?: () => void, titleVisible?: boolean, onSetDueDate?: (anchor?: HTMLElement) => void, calloutPickerRequest?: number|null, onCalloutPickerRequestHandled?: () => void, emptyTextStyle?: {bold:boolean,textColor:string|null,highlight:string|null}, onEmptyTextStyleChange?: (style:{bold:boolean,textColor:string|null,highlight:string|null}) => void}} props */
export default function NoteRichEditor({ data, content: suppliedContent, value, placeholder, mode = 'note', editable = true, itemPresentationKey = null, searchQuery = null, searchMode = 'word', onChange, onFinish, onEscape, onSubmit, onNavigateCell, onEmptyBackspace, emptyBackspaceBehavior, initialInput = null, onInitialInputConsumed, onEmptyEnter, onSplit, onIndent, onOutdent, onSetTitle, titleVisible = false, onSetDueDate, calloutPickerRequest = null, onCalloutPickerRequestHandled, emptyTextStyle, onEmptyTextStyleChange }) {
  const { registerEditor, unregisterEditor, trackEditorFinish } = useNoteEditing();
  const [hasValidationError, setHasValidationError] = useState(false);
  const [calloutPicker, setCalloutPicker] = useState(null);
  const calloutPickerRef = useRef(null);
  const initialCalloutRequestRef = useRef(calloutPickerRequest);
  const initialInputProgressRef = useRef({ sessionId: null, sequence: 0 });
  const reportValidationError = useCallback((error) => {
    setHasValidationError(Boolean(error));
  }, []);
  const latest = useRef({ onChange, onFinish, onEscape, onSubmit, onNavigateCell, onEmptyBackspace, onInitialInputConsumed, onEmptyEnter, onSplit, onIndent, onOutdent, onSetTitle, onSetDueDate, onEmptyTextStyleChange, onCalloutPickerRequestHandled });
  useLayoutEffect(() => {
    latest.current = { onChange, onFinish, onEscape, onSubmit, onNavigateCell, onEmptyBackspace, onInitialInputConsumed, onEmptyEnter, onSplit, onIndent, onOutdent, onSetTitle, onSetDueDate, onEmptyTextStyleChange, onCalloutPickerRequestHandled };
  }, [onChange, onFinish, onEscape, onSubmit, onNavigateCell, onEmptyBackspace, onInitialInputConsumed, onEmptyEnter, onSplit, onIndent, onOutdent, onSetTitle, onSetDueDate, onEmptyTextStyleChange, onCalloutPickerRequestHandled]);
  const [initialContent] = useState(() => mode === 'table-title'
    ? createPlainTitleContent(value)
    : suppliedContent || getNoteContent(data) || { type: 'doc', content: [{ type: 'paragraph' }] });
  const pendingContentRef = useRef(null);
  const rejectedPasteRef = useRef(false);
  const lastEmittedJSONRef = useRef(JSON.stringify(initialContent));
  const finishEditorRef = useRef(null);
  const mentionKeyHandlerRef = useRef(null);
  const lastReportedEmptyTextStyleRef = useRef(null);
  const emptyTextStyleSeedRef = useRef({ editor: null, ready: false });
  const applyingEmptyTextStyleRef = useRef(false);
  const metadataIdentityRef = useRef({ editor: null, itemPresentationKey: null });

  const readEmptyTextStyle = useCallback(current => normalizeTableCellTextStyle({
    bold: current.isActive('bold'),
    textColor: current.isActive('textColor') ? current.getAttributes('textColor')?.color : null,
    highlight: current.isActive('highlight') ? current.getAttributes('highlight')?.color : null
  }), []);

  const applyEmptyTextStyle = useCallback((current, style) => {
    const next = normalizeTableCellTextStyle(style);
    const chain = current.chain()
      .unsetMark('bold')
      .unsetMark('textColor')
      .unsetMark('highlight');
    if (next.bold) chain.setMark('bold');
    if (next.textColor) chain.setMark('textColor', { color: next.textColor });
    if (next.highlight) chain.setMark('highlight', { color: next.highlight });
    chain.run();
  }, []);

  const reportEmptyTextStyle = useCallback((current, transaction) => {
    if (mode !== 'table' || current.view.composing || current.state.doc.textContent.length > 0
        || applyingEmptyTextStyleRef.current) return;
    if (transaction && !transaction.docChanged && !transaction.storedMarksSet) return;
    if (emptyTextStyleSeedRef.current.editor !== current || !emptyTextStyleSeedRef.current.ready) return;
    if (transaction?.docChanged && transaction.before?.textContent?.length > 0) {
      const prior = normalizeTableCellTextStyle(getTableCellTextStyle({ content: transaction.before.toJSON() }));
      const active = readEmptyTextStyle(current);
      if (JSON.stringify(active) !== JSON.stringify(prior)) {
        applyingEmptyTextStyleRef.current = true;
        try { applyEmptyTextStyle(current, prior); }
        finally { applyingEmptyTextStyleRef.current = false; }
      }
    }
    const style = readEmptyTextStyle(current);
    const signature = JSON.stringify(style);
    if (lastReportedEmptyTextStyleRef.current === signature) return;
    lastReportedEmptyTextStyleRef.current = signature;
    latest.current.onEmptyTextStyleChange?.(style);
  }, [applyEmptyTextStyle, mode, readEmptyTextStyle]);

  const acceptTaskPaste = useCallback((slice, schema) => {
    if (rejectedPasteRef.current) return Slice.empty;
    const flattened = flattenTaskPasteSlice(slice, schema);
    const error = flattened && validateTodoContent(singleParagraphContent(flattened.content.content));
    if (!flattened || error) {
      rejectedPasteRef.current = true;
      reportValidationError(error || 'Pasted content exceeds the allowed size.');
      return Slice.empty;
    }
    return flattened;
  }, [reportValidationError]);

  const editor = useEditor({
    extensions: [...(mode === 'table-title' ? tableTitleExtensions : mode === 'note' ? noteEditorExtensions : mentionEditorExtensions), NoteContentGuard.configure({
      onValidationError: reportValidationError,
      validateContent: mode === 'table-title'
        ? content => {
          const text = getPlainTitleText(content);
          return text !== null && isPlainTextNoteWithinLimits(text)
            && new TextEncoder().encode(text).byteLength <= MAX_TABLE_METADATA_TEXT_BYTES
            ? null : 'Table title is invalid or too long.';
        }
        : mode === 'table-caption'
        ? content => validateNoteContent(content)
          || (new TextEncoder().encode(getNoteText({ content })).byteLength <= MAX_TABLE_METADATA_TEXT_BYTES
            ? null : 'Table caption is too long.')
        : mode === 'todo'
        ? taskContent => {
          const canonical = normalizeTaskEditorContent(taskContent);
          return canonical ? validateTodoContent(canonical) : 'To-do task content is invalid.';
        }
        : validateNoteContent
    })],
    content: initialContent,
    editable,
    immediatelyRender: false,
    shouldRerenderOnTransaction: false,
    editorProps: {
      handleDOMEvents: {
        copy: (view, event) => copyMentionSelection(view, event, { canPreserveMention: MENTION_EDITOR_MODES.has(mode) }),
        cut: (view, event) => copyMentionSelection(view, event, { canPreserveMention: MENTION_EDITOR_MODES.has(mode), cut: true }),
        paste: (view, event) => {
          rejectedPasteRef.current = false;
          if (!MENTION_EDITOR_MODES.has(mode)) return false;
          let payload;
          try { payload = event.clipboardData?.getData(INTERNAL_NOTE_CLIPBOARD_MIME) || ''; } catch { return false; }
          if (!payload) return false;
          event.preventDefault();
          try {
            if (new TextEncoder().encode(payload).byteLength > MAX_ITEM_DATA_BYTES) throw new Error('Pasted content exceeds the allowed size.');
            const packet = JSON.parse(payload);
            if (!packet || packet.version !== 1 || !packet.slice
                || Object.keys(packet).some(key => !['version', 'slice'].includes(key))) throw new Error('Pasted content is invalid.');
            let slice = Slice.fromJSON(view.state.schema, packet.slice);
            if (!selectionContainsMention(slice)) throw new Error('Pasted content is invalid.');
            if (mode === 'todo') {
              slice = acceptTaskPaste(slice, view.state.schema);
              if (!slice || rejectedPasteRef.current) {
                rejectedPasteRef.current = false;
                return true;
              }
            }
            const transaction = view.state.tr.replaceSelection(slice);
            const nextContent = transaction.doc.toJSON();
            const validationError = mode === 'todo'
              ? (normalizeTaskEditorContent(nextContent)
                ? validateTodoContent(normalizeTaskEditorContent(nextContent))
                : 'To-do task content is invalid.')
              : validateNoteContent(nextContent);
            if (validationError) {
              reportValidationError(validationError);
              return true;
            }
            view.dispatch(transaction.scrollIntoView());
          } catch {
            reportValidationError('Pasted content is invalid.');
          }
          return true;
        }
      },
      transformPastedHTML: html => {
        if (mode === 'table-title') return titlePasteHTML(html, reportValidationError, rejectedPasteRef);
        if (mode === 'todo' && typeof html === 'string'
          && new TextEncoder().encode(html).byteLength > MAX_ITEM_DATA_BYTES) {
          rejectedPasteRef.current = true;
          reportValidationError('Pasted content exceeds the allowed size.');
          return '';
        }
        const sanitized = sanitizePastedNoteHTML(html);
        return sanitized;
      },
      transformPasted: mode === 'todo' ? (slice, view) => acceptTaskPaste(slice, view.state.schema) : undefined,
      clipboardTextParser: mode === 'table-title' ? (text, _context, _plainText, view) => {
        if (!isPlainTextNoteWithinLimits(text) || new TextEncoder().encode(text).byteLength > MAX_TABLE_METADATA_TEXT_BYTES) {
          rejectedPasteRef.current = true;
          reportValidationError('Pasted title exceeds the allowed size.');
          return Slice.empty;
        }
        const doc = view.state.schema.nodeFromJSON(createPlainTitleContent(text));
        return Slice.maxOpen(doc.content);
      } : mode === 'todo' ? (text, _context, _plainText, view) => {
        if (!isPlainTextNoteWithinLimits(text)) {
          rejectedPasteRef.current = true;
          reportValidationError('Pasted content exceeds the allowed size.');
          return Slice.empty;
        }
        const doc = view.state.schema.nodeFromJSON(createTodoContent(text));
        return Slice.maxOpen(doc.content);
      } : undefined,
      handlePaste: () => {
        if (!rejectedPasteRef.current) return false;
        rejectedPasteRef.current = false;
        return true;
      },
      attributes: {
        class: 'note-rich-editor w-full outline-none select-text',
        'data-placeholder': placeholder || undefined,
        'aria-label': mode === 'todo' ? 'Task text' : mode === 'comment' ? 'Comment text' : mode === 'table' ? 'Table cell text' : mode === 'table-title' ? 'Table title' : mode === 'table-caption' ? 'Table caption' : 'Note text'
      },
      handleKeyDown: (_view, event) => {
        if (event.isComposing || event.keyCode === 229) return false;
        if (mentionKeyHandlerRef.current?.(event)) return true;
        if (editable && emptyBackspaceBehavior === 'native-caption'
          && (event.key === 'Backspace' || event.key === 'Delete')
          && isNativeEmptyCaptionDocument(editor)) {
          event.preventDefault();
          event.stopPropagation();
          latest.current.onEmptyBackspace?.();
          return true;
        }
        if (editable && emptyBackspaceBehavior === 'native-comment'
          && (event.key === 'Backspace' || event.key === 'Delete')
          && Number(event.shiftKey) + Number(event.altKey) + Number(event.ctrlKey) + Number(event.metaKey) <= 1
          && isNativeEmptyCommentDocument(editor)) {
          const handled = latest.current.onEmptyBackspace?.() === true;
          if (!handled) return false;
          event.preventDefault();
          event.stopPropagation();
          return true;
        }
        if (mode === 'table-title' && event.key === 'Enter' && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey) {
          event.preventDefault();
          event.stopPropagation();
          finishEditorRef.current?.();
          return true;
        }
        if (mode === 'table') {
          if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey
              && event.key.toLowerCase() === 'a' && editor?.state.doc.childCount === 1
              && editor.state.doc.firstChild?.type.name === 'paragraph'
              && editor.state.doc.firstChild.content.size === 0) {
            // There is no text to select. Keep the cell's stored typing mark intact.
            event.preventDefault();
            event.stopPropagation();
            return true;
          }
          if (event.key === 'Tab') {
            event.preventDefault();
            event.stopPropagation();
            latest.current.onNavigateCell?.(event.shiftKey ? -1 : 1);
            return true;
          }
          if (event.key === 'Enter' && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey) {
            event.preventDefault();
            event.stopPropagation();
            finishEditorRef.current?.();
            return true;
          }
        }
        if (mode === 'comment' && event.key === 'Enter' && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey) {
          event.preventDefault();
          event.stopPropagation();
          latest.current.onSubmit?.();
          return true;
        }
        if (mode === 'todo') {
          if (event.key === 'Tab') {
            event.preventDefault();
            (event.shiftKey ? latest.current.onOutdent : latest.current.onIndent)?.();
            return true;
          }
          if (event.key === 'Enter' && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey) {
            event.preventDefault();
            if (!editorHasText(editor)) latest.current.onEmptyEnter?.();
            else {
              const split = splitTaskAtSelection(editor);
              if (split) latest.current.onSplit?.(...split);
            }
            return true;
          }
          if (event.key === 'Backspace' && !event.shiftKey && !event.metaKey && !event.ctrlKey
            && !event.altKey && !editorHasText(editor)) {
            event.preventDefault();
            latest.current.onEmptyBackspace?.();
            return true;
          }
        }
        if (event.key === 'Escape') {
          event.preventDefault();
          if (mode === 'comment' || mode === 'table' || mode === 'table-title' || mode === 'table-caption') event.stopPropagation();
          if (latest.current.onEscape) latest.current.onEscape();
          else finishEditorRef.current?.();
          return true;
        }
        if (emptyBackspaceBehavior !== 'native-caption' && emptyBackspaceBehavior !== 'native-comment' && event.key === 'Backspace' && !event.shiftKey && !event.metaKey && !event.ctrlKey
          && !event.altKey && !editorHasText(editor)) {
          event.preventDefault();
          if (mode === 'note' && editor.commands.undoInputRule()) return true;
          latest.current.onEmptyBackspace?.();
          return true;
        }
        return false;
      }
    },
    onUpdate: ({ editor: current }) => {
      if (current.view.composing) return;
      const rawContent = current.getJSON();
      if (mode === 'table-title') {
        const text = currentEditorValue(current, mode);
        if (text !== null) {
          lastEmittedJSONRef.current = JSON.stringify(rawContent);
          latest.current.onChange?.(text);
        }
        return;
      }
      const nextContent = mode === 'todo' ? normalizeTaskEditorContent(rawContent) : rawContent;
      if (!nextContent) return;
      lastEmittedJSONRef.current = JSON.stringify(rawContent);
      latest.current.onChange?.(nextContent, getMeasuredEditorHeight(current.view.dom, mode));
    },
    onTransaction: ({ editor: current, transaction }) => {
      if (mode === 'note' && transaction.docChanged) {
        getEditorBoardLinkMetadataStore(current).setIds(collectBoardLinkIds(current.getJSON()));
      }
      reportEmptyTextStyle(current, transaction);
    }
  });

  useEffect(() => {
    if (!editor) return;
    const query = typeof searchQuery === 'string' ? searchQuery : '';
    const previous = CANVAS_SEARCH_HIGHLIGHT_KEY.getState(editor.state);
    if (!previous || previous.query === query && previous.mode === searchMode) return;
    editor.view.dispatch(editor.state.tr.setMeta(CANVAS_SEARCH_HIGHLIGHT_KEY, {
      query,
      mode: searchMode
    }).setMeta('addToHistory', false));
  }, [editor, searchMode, searchQuery]);

  useEffect(() => {
    if (!editor || mode !== 'note') return undefined;
    return () => disposeEditorBoardLinkMetadataStore(editor);
  }, [editor, mode]);

  useEffect(() => {
    if (!editor || !initialInput?.sessionId || !Array.isArray(initialInput.chunks)) return;
    const progress = initialInputProgressRef.current;
    if (progress.sessionId !== initialInput.sessionId) {
      progress.sessionId = initialInput.sessionId;
      progress.sequence = 0;
    }
    const pending = initialInput.chunks.filter(chunk => chunk.sequence > progress.sequence
      && (typeof chunk.text === 'string' || chunk.backspace === true));
    if (!pending.length) return;
    const lastSequence = pending[pending.length - 1].sequence;
    for (const chunk of pending) {
      if (typeof chunk.text === 'string' && chunk.text) {
        editor.chain().focus('end').command(({ tr }) => {
          const { from, to } = tr.selection;
          tr.insertText(chunk.text, from, to);
          return true;
        }).run();
      } else if (chunk.backspace) {
        editor.chain().focus('end').command(({ tr }) => {
          const selection = tr.selection;
          const nodeBefore = selection.$from.nodeBefore;
          if (!selection.empty || !nodeBefore?.isText) return false;
          const lastCharacter = Array.from(nodeBefore.text || '').at(-1);
          if (!lastCharacter) return false;
          tr.delete(selection.from - lastCharacter.length, selection.from);
          return true;
        }).run();
      }
    }
    progress.sequence = lastSequence;
    latest.current.onInitialInputConsumed?.(initialInput.sessionId, lastSequence);
  }, [editor, initialInput]);

  useEffect(() => {
    if (!editor || mode !== 'note') return;
    const previous = metadataIdentityRef.current;
    const identityChanged = previous.editor === editor && previous.itemPresentationKey !== itemPresentationKey;
    metadataIdentityRef.current = { editor, itemPresentationKey };
    getEditorBoardLinkMetadataStore(editor).setIds(collectBoardLinkIds(editor.getJSON()), identityChanged);
  }, [editor, itemPresentationKey, mode]);

  const closeCalloutPicker = useCallback((reason) => {
    calloutPickerRef.current = null;
    setCalloutPicker(null);
    if (reason === 'escape' && editor?.isEditable) editor.commands.focus();
  }, [editor]);
  const openCalloutPickerAt = useCallback((position, anchor) => {
    if (!editor || mode !== 'note' || !editable || !calloutAt(editor, position) || !(anchor instanceof HTMLElement)) return false;
    const selection = TextSelection.near(editor.state.doc.resolve(Math.min(position + 1, editor.state.doc.content.size)));
    editor.view.dispatch(editor.state.tr.setSelection(selection));
    const next = { position, anchor };
    calloutPickerRef.current = next;
    setCalloutPicker(next);
    return true;
  }, [editable, editor, mode]);
  const chooseCalloutIcon = useCallback(icon => {
    const current = calloutPickerRef.current;
    if (!editor || !current || !calloutAt(editor, current.position)) {
      closeCalloutPicker('removed');
      return;
    }
    const node = editor.state.doc.nodeAt(current.position);
    const transaction = editor.state.tr.setNodeMarkup(current.position, undefined, { ...node.attrs, icon });
    const nextPosition = transaction.mapping.map(current.position, 1);
    if (transaction.doc.nodeAt(nextPosition)?.type.name !== 'callout') {
      closeCalloutPicker('removed');
      return;
    }
    transaction.setSelection(TextSelection.near(transaction.doc.resolve(Math.min(nextPosition + 1, transaction.doc.content.size))));
    editor.view.dispatch(transaction);
    editor.commands.focus();
    closeCalloutPicker('select');
  }, [closeCalloutPicker, editor]);

  useEffect(() => {
    if (!editor || mode !== 'note' || !editable) return undefined;
    const onCalloutIcon = event => {
      if (event.detail?.editor !== editor) return;
      openCalloutPickerAt(event.detail.position, event.detail.anchor);
    };
    window.addEventListener(NOTE_CALLOUT_ICON_EVENT, onCalloutIcon);
    return () => window.removeEventListener(NOTE_CALLOUT_ICON_EVENT, onCalloutIcon);
  }, [editable, editor, mode, openCalloutPickerAt]);

  useEffect(() => {
    if (!editor || !calloutPicker) return undefined;
    const mapPosition = ({ transaction }) => {
      const current = calloutPickerRef.current;
      if (!current) return;
      const result = transaction.mapping.mapResult(current.position, 1);
      if (result.deleted || transaction.doc.nodeAt(result.pos)?.type.name !== 'callout') {
        closeCalloutPicker('removed');
        return;
      }
      if (result.pos !== current.position) {
        const next = { ...current, position: result.pos };
        calloutPickerRef.current = next;
        setCalloutPicker(next);
      }
    };
    editor.on('transaction', mapPosition);
    return () => { editor.off('transaction', mapPosition); };
  }, [calloutPicker, closeCalloutPicker, editor]);

  const mentionPicker = useMentionPicker({ editor, mode, enabled: editable });
  useLayoutEffect(() => {
    mentionKeyHandlerRef.current = mentionPicker.handleKeyDown;
    return () => {
      if (mentionKeyHandlerRef.current === mentionPicker.handleKeyDown) mentionKeyHandlerRef.current = null;
    };
  }, [mentionPicker.handleKeyDown]);

  useLayoutEffect(() => {
    if (!editor || mode !== 'table') return;
    if (emptyTextStyleSeedRef.current.editor === editor && emptyTextStyleSeedRef.current.ready) return;
    lastReportedEmptyTextStyleRef.current = null;
    emptyTextStyleSeedRef.current = { editor, ready: false };
    if (editor.state.doc.textContent.length === 0) {
      const target = normalizeTableCellTextStyle(emptyTextStyle);
      if (JSON.stringify(readEmptyTextStyle(editor)) !== JSON.stringify(target)) {
        applyingEmptyTextStyleRef.current = true;
        try { applyEmptyTextStyle(editor, target); }
        finally { applyingEmptyTextStyleRef.current = false; }
      }
    }
    emptyTextStyleSeedRef.current = { editor, ready: true };
    reportEmptyTextStyle(editor);
  }, [applyEmptyTextStyle, editor, emptyTextStyle, mode, readEmptyTextStyle, reportEmptyTextStyle]);

  useLayoutEffect(() => {
    finishEditorRef.current = () => {
      if (editor?.view?.composing) return false;
      return trackEditorFinish(editor, latest.current.onFinish?.(), itemPresentationKey);
    };
  }, [editor, itemPresentationKey, trackEditorFinish]);

  useEffect(() => { editor?.setEditable(editable, false); }, [editable, editor]);

  useEffect(() => {
    if (!editor) return undefined;
    registerEditor(editor, {
      mode,
      itemPresentationKey,
      onSetTitle: mode === 'todo' ? () => latest.current.onSetTitle?.() : null,
      titleVisible: mode === 'todo' && titleVisible,
      onFinish: () => finishEditorRef.current?.(),
      onSetDueDate: mode === 'todo' ? anchor => latest.current.onSetDueDate?.(anchor) : null
    });
    return () => { unregisterEditor(editor); };
  }, [editor, itemPresentationKey, mode, registerEditor, titleVisible, unregisterEditor]);

  useEffect(() => {
    if (!editor) return undefined;
    const requestedOrdinal = initialCalloutRequestRef.current;
    if (mode !== 'note' || !Number.isInteger(requestedOrdinal)) {
      editor.commands.focus('end');
      return undefined;
    }
    const openRequestedCallout = () => {
      // Keep the request until this frame runs. StrictMode can cancel the first
      // effect frame during its setup/cleanup check.
      initialCalloutRequestRef.current = null;
      const position = findCalloutPosition(editor, requestedOrdinal);
      const nodeDOM = Number.isInteger(position) ? editor.view.nodeDOM(position) : null;
      const anchor = nodeDOM instanceof Element ? nodeDOM.querySelector('.note-callout-icon') : null;
      if (Number.isInteger(position) && anchor instanceof HTMLElement) openCalloutPickerAt(position, anchor);
      else editor.commands.focus('end');
      latest.current.onCalloutPickerRequestHandled?.();
    };
    const frame = requestAnimationFrame(openRequestedCallout);
    return () => cancelAnimationFrame(frame);
  }, [editor, mode, openCalloutPickerAt]);

  useEffect(() => {
    if (!editor || (mode !== 'table-title' && !data)) return;
    const nextContent = mode === 'table-title'
      ? createPlainTitleContent(value)
      : suppliedContent || getNoteContent(data);
    const currentContent = mode === 'table-title'
      ? createPlainTitleContent(currentEditorValue(editor, mode) || '')
      : mode === 'todo' ? normalizeTaskEditorContent(editor.getJSON()) : editor.getJSON();
    if (nextContent && !equalJSON(currentContent, nextContent)) {
      if (JSON.stringify(nextContent) === lastEmittedJSONRef.current) return;
      if (editor.view.composing) pendingContentRef.current = nextContent;
      else {
        editor.commands.setContent(nextContent, { emitUpdate: false });
        if (mode === 'note') {
          getEditorBoardLinkMetadataStore(editor).setIds(collectBoardLinkIds(nextContent));
        }
        lastEmittedJSONRef.current = JSON.stringify(nextContent);
      }
    } else pendingContentRef.current = null;
  }, [data, editor, mode, suppliedContent, value]);

  useEffect(() => {
    if (!editor) return undefined;
    let mounted = true;
    /** @param {{event?: FocusEvent}} [payload] */
    const handleBlur = (payload = {}) => {
      const nextTarget = payload.event?.relatedTarget;
      if (nextTarget instanceof Element && nextTarget.closest?.('[data-note-toolbar], [data-note-link-popover]')) return;
      queueMicrotask(() => {
        if (!mounted || !editor.view?.dom?.isConnected) return;
        const active = document.activeElement;
        if (editor.isFocused || active?.closest?.('[data-note-toolbar], [data-note-link-popover]')) return;
        finishEditorRef.current?.();
      });
    };
    editor.on('blur', handleBlur);
    return () => { mounted = false; editor.off('blur', handleBlur); };
  }, [editor]);

  useEffect(() => {
    if (!editor) return undefined;
    const measure = () => {
      const element = editor.view.dom;
      if (element.isConnected && !editor.view.composing) {
        const rawContent = editor.getJSON();
        const content = mode === 'table-title'
          ? currentEditorValue(editor, mode)
          : mode === 'todo' ? normalizeTaskEditorContent(rawContent) : rawContent;
        if (content) latest.current.onChange?.(content, getMeasuredEditorHeight(element, mode), 'measure');
      }
    };
    let frame = requestAnimationFrame(measure);
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    });
    observer.observe(editor.view.dom);
    const finishComposition = () => {
      reportEmptyTextStyle(editor);
      const pending = pendingContentRef.current;
      pendingContentRef.current = null;
      if (pending && JSON.stringify(pending) !== lastEmittedJSONRef.current && !equalJSON(editor.getJSON(), pending)) {
        editor.commands.setContent(pending, { emitUpdate: false });
        lastEmittedJSONRef.current = JSON.stringify(pending);
      } else {
        const rawContent = editor.getJSON();
        const content = mode === 'table-title'
          ? currentEditorValue(editor, mode)
          : mode === 'todo' ? normalizeTaskEditorContent(rawContent) : rawContent;
        if (!content) return;
        lastEmittedJSONRef.current = JSON.stringify(rawContent);
        latest.current.onChange?.(content, getMeasuredEditorHeight(editor.view.dom, mode), 'document');
      }
    };
    editor.view.dom.addEventListener('compositionend', finishComposition);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      editor.view.dom.removeEventListener('compositionend', finishComposition);
    };
  }, [editor, mode, reportEmptyTextStyle]);

  return (
    <div className="w-full min-w-0">
      <EditorContent editor={editor} className={`w-full min-w-0 ${mode === 'todo' ? 'todo-task-editor' : ''}`} />
      {mentionPicker.popup}
      {calloutPicker && <CalloutIconPicker anchor={calloutPicker.anchor}
        selectedIcon={getCalloutIcon(editor?.state.doc.nodeAt(calloutPicker.position)?.attrs.icon)}
        onSelect={chooseCalloutIcon} onClose={closeCalloutPicker} />}
      {hasValidationError && <p className="mt-1 text-xs text-red-700" role="alert" aria-live="assertive">This change is too large or uses unsupported formatting.</p>}
    </div>
  );
}
