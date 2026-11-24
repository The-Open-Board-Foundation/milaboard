import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import { Extension, type Editor, type Content } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { DOMParser as ProseMirrorDOMParser, Slice, type Node as PMNode, type Schema } from '@tiptap/pm/model';
import type { EditorView } from '@tiptap/pm/view';
import { Plugin, TextSelection, type Transaction } from '@tiptap/pm/state';
import { getNoteContent, getNoteText, isPlainTextNoteWithinLimits, validateNoteContent } from '../../../shared/domain/noteContent';
import { isValidTaskDue } from '../../../shared/domain/taskDueDate';
import { MAX_ITEM_DATA_BYTES } from '../../../shared/domain/limits';
import { createTodoContent, validateTodoContent, type TaskDue } from '../../../shared/domain/todoContent';
import { MAX_TABLE_METADATA_TEXT_BYTES } from '../../../shared/domain/tableContent';
import { TODO_TASK_COPY_MIME, TODO_TASK_CUT_MIME } from '../../../shared/domain/clipboardTypes';
import { getTableCellTextStyle, normalizeTableCellTextStyle } from '../../../shared/domain/tableTextStyle';
import { getCalloutIcon } from '../../../shared/domain/noteCallout';
import { flattenTaskPasteSlice } from '../todos/taskPaste';
import { NoteContentGuard, sanitizePastedNoteHTML } from './NoteContentGuard';
import { useNoteEditing } from './useNoteEditing';
import { useEditorDraftRecovery } from './editorDraftRecovery';
import { useMentionPicker } from '../mentions/useMentionPicker';
import { getMountedEditorView } from './getMountedEditorView';
import { NOTE_CALLOUT_ICON_EVENT } from './noteEditorExtensions';
import { CANVAS_SEARCH_HIGHLIGHT_KEY } from './CanvasSearchHighlight';
import { mentionEditorExtensions, noteEditorExtensions } from './noteEditorSchema';
import { collectBoardLinkIds, disposeEditorBoardLinkMetadataStore, getEditorBoardLinkMetadataStore } from './boardLinkMetadata';
import CalloutIconPicker from './CalloutIconPicker';
import type { NoteNode } from './noteTypes';
import type { ItemData } from '../../tools/cardConfiguration';
import { INTERNAL_NOTE_CLIPBOARD_MIME } from '../../../shared/domain/clipboardTypes';

/** The task data that goes to the clipboard with a copied to-do row. */
interface TodoClipboardTask {
  id: string;
  completed: boolean;
  due?: TaskDue;
  showDueDate: boolean;
  showAssignments: boolean;
  assignmentCopySource?: AssignmentCopyDetails | null;
  expectedTask: Record<string, unknown>;
}

/** Where a copied task assignment comes from, and what it was when copied. */
interface AssignmentCopyDetails {
  expectedAssigneeIds?: string[];
  expectedTaskContent?: unknown;
  expectedCompleted?: boolean;
  [field: string]: unknown;
}

/** Names the source of a cut task so the move keeps its assignment. */
interface CutReference {
  sourceMutationId?: string;
  [field: string]: unknown;
}

/** The open callout icon picker: where the callout is and where to place the picker. */
interface CalloutPickerState {
  position: number;
  anchor: HTMLElement;
  [field: string]: unknown;
}

const MENTION_EDITOR_MODES = new Set<string>(['note', 'todo', 'comment']);

const getMeasuredEditorHeight = (element: HTMLElement, mode: string) => {
  if (mode === 'note' && element.closest('.mila-canvas-note')) {
    const height = Number.parseFloat(window.getComputedStyle(element).height);
    if (Number.isFinite(height) && height > 0) return height;
  }
  return element.scrollHeight;
};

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

function createPlainTitleContent(value: unknown): NoteNode {
  const text = typeof value === 'string' ? value.replace(/\r\n?/g, '\n') : '';
  const content: NoteNode[] = [];
  for (const [index, line] of text.split('\n').entries()) {
    if (index) content.push({ type: 'hardBreak' });
    if (line) content.push({ type: 'text', text: line });
  }
  return { type: 'doc', content: [{ type: 'paragraph', ...(content.length ? { content } : {}) }] };
}

function getPlainTitleText(content: NoteNode | null | undefined): string | null {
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

function findCalloutPosition(editor: Editor, ordinal: number) {
  let current = 0;
  let found: number | null = null;
  editor.state.doc.descendants((node: PMNode, position: number) => {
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

function calloutAt(editor: Editor, position: unknown) {
  return typeof position === 'number' && Number.isInteger(position) && editor.state.doc.nodeAt(position)?.type.name === 'callout';
}

function currentEditorValue(editor: Editor, mode: string) {
  const content = editor.getJSON();
  if (mode !== 'table-title') return content;
  const text = getPlainTitleText(content);
  return text !== null && isPlainTextNoteWithinLimits(text)
    && new TextEncoder().encode(text).byteLength <= MAX_TABLE_METADATA_TEXT_BYTES ? text : null;
}

const PASTE_BLOCK_TAGS = /^(ADDRESS|ARTICLE|ASIDE|BLOCKQUOTE|DIV|DL|FIELDSET|FIGURE|H[1-6]|LI|OL|P|PRE|SECTION|TABLE|TR|UL)$/;

function flattenHtmlText(node: Node): string {
  if (node.nodeType === 3) return node.nodeValue || '';
  if (node.nodeType !== 1 && node.nodeType !== 9 && node.nodeType !== 11) return '';
  if (node instanceof Element && node.tagName === 'BR') return '\n';
  const children = Array.from(node.childNodes || []);
  let text = '';
  let previousWasBlock = false;
  children.forEach((child: ChildNode, index) => {
    const isBlock = child instanceof Element && PASTE_BLOCK_TAGS.test(child.tagName);
    if (index > 0 && (previousWasBlock || isBlock)) text += '\n';
    text += flattenHtmlText(child);
    previousWasBlock = isBlock;
  });
  return text;
}

function escapeHTML(text: string) {
  const entities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return text.replace(/[&<>"']/g, (character: string) => entities[character]);
}

function titlePasteHTML(html: unknown, reportValidationError: (message: string) => void, rejectedPasteRef: { current: boolean }) {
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

function equalJSON(left: unknown, right: unknown) {
  try { return JSON.stringify(left) === JSON.stringify(right); }
  catch { return false; }
}

function singleParagraphContent(inlineNodes: unknown): NoteNode {
  const content: NoteNode[] = Array.isArray(inlineNodes) ? inlineNodes.map((node: { toJSON?: () => NoteNode } & NoteNode) => node.toJSON ? node.toJSON() : node) : [];
  return { type: 'doc', content: [{ type: 'paragraph', ...(content.length ? { content } : {}) }] };
}

function normalizeTaskEditorContent(value: NoteNode | null | undefined): NoteNode | null {
  if (!value || value.type !== 'doc' || !Array.isArray(value.content) || value.content.length !== 1) return null;
  const [paragraph] = value.content;
  if (!paragraph || paragraph.type !== 'paragraph' || !Array.isArray(paragraph.content) && paragraph.content !== undefined) return null;
  const attrs = paragraph.attrs;
  if (attrs && (Object.keys(attrs).some(key => !['size', 'textAlign'].includes(key))
      || (attrs.size !== undefined && attrs.size !== 'normal')
      || (attrs.textAlign !== undefined && attrs.textAlign !== null && attrs.textAlign !== 'left'))) return null;
  return singleParagraphContent(paragraph.content || []);
}

function editorHasText(editor: Editor) {
  return Boolean(getNoteText({ content: editor?.getJSON?.() }));
}

function isNativeEmptyCaptionDocument(editor: Editor) {
  const document = editor?.getJSON?.();
  const paragraph = document?.content?.length === 1 ? document.content[0] : null;
  return document?.type === 'doc' && paragraph?.type === 'paragraph'
    && (!Array.isArray(paragraph.content) || paragraph.content.length === 0);
}

function isNativeEmptyCommentDocument(editor: Editor) {
  const content = editor?.state?.doc?.content;
  if (!content || content.childCount === 0) return true;
  if (content.childCount !== 1) return false;
  const paragraph = content.firstChild;
  return paragraph?.type?.name === 'paragraph'
    && paragraph.textContent === ''
    && paragraph.nodeSize <= 2;
}

function selectionContainsMention(slice: Slice | undefined) {
  let found = false;
  slice?.content?.descendants((node: PMNode) => {
    if (node.type.name === 'mention') found = true;
  });
  return found;
}

function copyMentionSelection(view: EditorView, event: ClipboardEvent, { canPreserveMention, cut = false }: { canPreserveMention: boolean; cut?: boolean }) {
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

function isFullTodoTaskSelection(view: EditorView) {
  const { selection, doc } = view.state;
  if (!(selection instanceof TextSelection) || selection.empty || doc.childCount !== 1) return false;
  const paragraph = doc.firstChild;
  return paragraph?.type.name === 'paragraph'
    && selection.$from.parent === paragraph && selection.$to.parent === paragraph
    && selection.$from.parentOffset === 0 && selection.$to.parentOffset === paragraph.content.size;
}

function todoTaskDueAttribute(due: TaskDue | undefined) {
  if (!due || !isValidTaskDue(due)) return null;
  const hasTime = Object.hasOwn(due, 'at');
  let timestamp;
  if (hasTime) timestamp = Date.parse(due.at ?? '');
  else {
    const [year, month, day] = (due.date ?? '').split('-').map(Number);
    const localDate = new Date(0);
    localDate.setHours(0, 0, 0, 0);
    localDate.setFullYear(year, month - 1, day);
    timestamp = localDate.getTime();
    if (localDate.getFullYear() !== year || localDate.getMonth() !== month - 1 || localDate.getDate() !== day) return null;
  }
  if (!Number.isSafeInteger(timestamp)) return null;
  const reminder = due.reminder || { type: 'none', at: null };
  const reminderTimestamp = reminder.at === null ? null : Date.parse(reminder.at);
  if (reminderTimestamp !== null && !Number.isSafeInteger(reminderTimestamp)) return null;
  return JSON.stringify({ timestamp, hasTime, reminder: reminder.type, reminderTimestamp });
}

function writeTodoTaskSelection(view: EditorView, event: ClipboardEvent, task: TodoClipboardTask | null | undefined, { includeAssignmentCopy = true, cutReference = null }: { includeAssignmentCopy?: boolean; cutReference?: CutReference | null } = {}) {
  if (!task || !event.clipboardData || !isFullTodoTaskSelection(view)) return false;
  const slice = view.state.selection.content();
  try {
    const { dom, text } = view.serializeForClipboard(slice);
    const itemId = typeof task.id === 'string' && /^[0-9A-Za-z_-]{1,128}$/.test(task.id) ? task.id : '';
    const due = todoTaskDueAttribute(task.due);
    const checked = task.completed === true ? 'true' : 'false';
    const dueAttribute = due === null ? '' : ` data-mn-task-due-date="${due.replaceAll('&', '&amp;').replaceAll('"', '&quot;')}"`;
    const html = `<ul data-type="taskList"><li data-type="taskItem" data-task-id="${itemId}" data-checked="${checked}" data-mn-task-show-due-date="${task.showDueDate === true}" data-mn-task-show-assignments="${task.showAssignments === true}"${dueAttribute}><label><input type="checkbox"${task.completed === true ? ' checked="checked"' : ''}><span></span></label><div>${dom.innerHTML}</div></li></ul>`;
    const payload = JSON.stringify({ version: 1, slice: slice.toJSON() });
    const clipboard = event.clipboardData;
    clipboard.clearData();
    clipboard.setData('text/html', html);
    clipboard.setData('text/plain', text);
    if (selectionContainsMention(slice) && new TextEncoder().encode(payload).byteLength <= MAX_ITEM_DATA_BYTES) {
      clipboard.setData(INTERNAL_NOTE_CLIPBOARD_MIME, payload);
    }
    const assignmentSource = task.assignmentCopySource;
    if (includeAssignmentCopy && task.showAssignments === true && assignmentSource
        && Array.isArray(assignmentSource.expectedAssigneeIds) && assignmentSource.expectedAssigneeIds.length
        && assignmentSource.expectedTaskContent && assignmentSource.expectedCompleted !== undefined) {
      const assignmentPayload = JSON.stringify({ version: 1, ...assignmentSource });
      if (new TextEncoder().encode(assignmentPayload).byteLength <= MAX_ITEM_DATA_BYTES) {
        clipboard.setData(TODO_TASK_COPY_MIME, assignmentPayload);
      }
    }
    if (cutReference) {
      const cutPayload = JSON.stringify({ version: 1, ...cutReference });
      if (new TextEncoder().encode(cutPayload).byteLength <= MAX_ITEM_DATA_BYTES) {
        clipboard.setData(TODO_TASK_CUT_MIME, cutPayload);
      }
    }
    event.preventDefault();
    return true;
  } catch {
    return false;
  }
}


function splitTaskAtSelection(editor: Editor): [NoteNode, NoteNode] | null {
  const { $from, $to } = editor.state.selection;
  if ($from.parent.type.name !== 'paragraph' || $from.parent !== $to.parent) return null;
  return [
    singleParagraphContent($from.parent.cut(0, $from.parentOffset).content.content),
    singleParagraphContent($from.parent.cut($to.parentOffset).content.content)
  ];
}


export default function NoteRichEditor({ data, content: suppliedContent, value, placeholder, mode = 'note', editable = true, focusOnMount = false, itemPresentationKey = null, activeRecoveryScopeKey = null, recoveryTaskId = null, recoveryRowId = null, recoveryColumnId = null, recoverySourceData, searchQuery = null, searchMode = 'word', onChange, onCompositionDraft, onFinish, onEscape, onSubmit, onNavigateCell, onEmptyBackspace, emptyBackspaceBehavior, initialInput = null, onInitialInputConsumed, onEmptyEnter, onSplit, onIndent, onOutdent, onSetTitle, titleVisible = false, onSetDueDate, todoTaskClipboard = null, todoTaskCutPending = false, createTodoTaskCutReference, onTodoTaskCut, onTodoTaskCutFailure, calloutPickerRequest = null, onCalloutPickerRequestHandled, emptyTextStyle, onEmptyTextStyleChange }: {data?: unknown, content?: NoteNode | string | null, value?: unknown, placeholder?: string, mode?: 'note'|'todo'|'comment'|'table'|'table-title'|'table-caption', editable?: boolean, focusOnMount?: boolean, itemPresentationKey?: string | null, activeRecoveryScopeKey?: string|null, recoveryTaskId?: string|null, recoveryRowId?: string|null, recoveryColumnId?: string|null, recoverySourceData?: ItemData, searchQuery?: string|null, searchMode?: 'phrase'|'word', onChange?(content: NoteNode | string, height?: number, reason?: 'document'|'measure'): void, onCompositionDraft?: (snapshot:{content:object,domText:string}) => boolean, onFinish?: () => void, onEscape?: () => void, onSubmit?: () => void, onNavigateCell?: (direction: number) => void, onEmptyBackspace?: () => boolean|void, emptyBackspaceBehavior?: 'native-caption'|'native-comment', initialInput?: {sessionId: number, chunks: Array<{sequence: number, text?: string, backspace?: boolean}>}|null, onInitialInputConsumed?: (sessionId: number, sequence: number) => void, onEmptyEnter?: () => void, onSplit?(before: NoteNode, after: NoteNode): void, onIndent?: () => void, onOutdent?: () => void, onSetTitle?: () => void, titleVisible?: boolean, onSetDueDate?: (anchor?: HTMLElement) => void, todoTaskClipboard?: TodoClipboardTask|null, todoTaskCutPending?: boolean, createTodoTaskCutReference?: (details:{content:object,completed:boolean})=>CutReference|null, onTodoTaskCut?: (request: {taskId:string,expectedTask:object,mutationId?:string,isCurrentEditor:()=>boolean}) => Promise<boolean>|boolean, onTodoTaskCutFailure?: (taskId:string,message:string)=>void, calloutPickerRequest?: number|null, onCalloutPickerRequestHandled?: () => void, emptyTextStyle?: {bold:boolean,textColor:string|null,highlight:string|null}, onEmptyTextStyleChange?: (style:{bold:boolean,textColor:string|null,highlight:string|null}) => void}) {
  const { registerEditor, unregisterEditor, trackEditorFinish } = useNoteEditing();
  const editorDraftRecovery: { saveDraft?: (draft: {
    boardScope: string; containerId: string | null; itemId: string; baseContent: object;
    domText: string; sourceSignature: string; editorKind?: string; taskId?: string;
    rowId?: string; columnId?: string;
  }) => boolean } | null = useEditorDraftRecovery();
  const saveEditorDraft = editorDraftRecovery?.saveDraft;
  const [hasValidationError, setHasValidationError] = useState(false);
  const [calloutPicker, setCalloutPicker] = useState<CalloutPickerState | null>(null);
  const calloutPickerRef = useRef<CalloutPickerState | null>(null);
  const initialCalloutRequestRef = useRef(calloutPickerRequest);
  const focusRequestHandledRef = useRef(false);
  const initialInputProgressRef = useRef<{ sessionId: number | null; sequence: number }>({ sessionId: null, sequence: 0 });
  const reportValidationError = useCallback((error: unknown) => {
    setHasValidationError(Boolean(error));
  }, []);
  const latest = useRef({ onChange, onCompositionDraft, onFinish, onEscape, onSubmit, onNavigateCell, onEmptyBackspace, onInitialInputConsumed, onEmptyEnter, onSplit, onIndent, onOutdent, onSetTitle, onSetDueDate, todoTaskClipboard, todoTaskCutPending, createTodoTaskCutReference, onTodoTaskCut, onTodoTaskCutFailure, onEmptyTextStyleChange, onCalloutPickerRequestHandled, editable });
  const sourceDataRef = useRef(data);
  useLayoutEffect(() => {
    latest.current = { onChange, onCompositionDraft, onFinish, onEscape, onSubmit, onNavigateCell, onEmptyBackspace, onInitialInputConsumed, onEmptyEnter, onSplit, onIndent, onOutdent, onSetTitle, onSetDueDate, todoTaskClipboard, todoTaskCutPending, createTodoTaskCutReference, onTodoTaskCut, onTodoTaskCutFailure, onEmptyTextStyleChange, onCalloutPickerRequestHandled, editable };
  }, [editable, onChange, onCompositionDraft, onFinish, onEscape, onSubmit, onNavigateCell, onEmptyBackspace, onInitialInputConsumed, onEmptyEnter, onSplit, onIndent, onOutdent, onSetTitle, onSetDueDate, todoTaskClipboard, todoTaskCutPending, createTodoTaskCutReference, onTodoTaskCut, onTodoTaskCutFailure, onEmptyTextStyleChange, onCalloutPickerRequestHandled]);
  useLayoutEffect(() => { sourceDataRef.current = recoverySourceData ?? data; }, [data, recoverySourceData]);
  const [initialContent] = useState(() => mode === 'table-title'
    ? createPlainTitleContent(value)
    : suppliedContent || getNoteContent(data) || { type: 'doc', content: [{ type: 'paragraph' }] });
  const pendingContentRef = useRef<NoteNode | string | null>(null);
  const rejectedPasteRef = useRef(false);
  const lastEmittedJSONRef = useRef(JSON.stringify(initialContent));
  const finishEditorRef = useRef<(() => unknown) | null>(null);
  const mentionKeyHandlerRef = useRef<((event: KeyboardEvent) => boolean) | null>(null);
  const lastReportedEmptyTextStyleRef = useRef<string | null>(null);
  const emptyTextStyleSeedRef = useRef<{ editor: Editor | null; ready: boolean }>({ editor: null, ready: false });
  const applyingEmptyTextStyleRef = useRef(false);
  const metadataIdentityRef = useRef<{ editor: Editor | null; itemPresentationKey: string | null }>({ editor: null, itemPresentationKey: null });
  const allowingTaskCutSyncRef = useRef(false);

  const readEmptyTextStyle = useCallback((current: Editor) => normalizeTableCellTextStyle({
    bold: current.isActive('bold'),
    textColor: current.isActive('textColor') ? current.getAttributes('textColor')?.color : null,
    highlight: current.isActive('highlight') ? current.getAttributes('highlight')?.color : null
  }), []);

  const applyEmptyTextStyle = useCallback((current: Editor, style: unknown) => {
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

  const reportEmptyTextStyle = useCallback((current: Editor, transaction?: Transaction) => {
    const view = getMountedEditorView(current);
    if (mode !== 'table' || !view || view.composing || current.state.doc.textContent.length > 0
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

  const acceptTaskPaste = useCallback((slice: Slice | undefined, schema: Schema) => {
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

  // These refs are read only when ProseMirror filters a later transaction.
  // eslint-disable-next-line react-hooks/refs
  const taskCutGuardExtension = mode === 'todo' ? Extension.create({
    name: 'todoTaskCutPendingGuard',
    addProseMirrorPlugins: () => [new Plugin({
      filterTransaction: transaction => !latest.current.todoTaskCutPending
        || !transaction.docChanged || allowingTaskCutSyncRef.current
    })]
  }) : null;

  const editor = useEditor({
    extensions: [...(mode === 'table-title' ? tableTitleExtensions : mode === 'note' ? noteEditorExtensions : mentionEditorExtensions),
      ...(taskCutGuardExtension ? [taskCutGuardExtension] : []), NoteContentGuard.configure({
      onValidationError: reportValidationError,
      validateContent: mode === 'table-title'
        ? (content: NoteNode) => {
          const text = getPlainTitleText(content);
          return text !== null && isPlainTextNoteWithinLimits(text)
            && new TextEncoder().encode(text).byteLength <= MAX_TABLE_METADATA_TEXT_BYTES
            ? null : 'Table title is invalid or too long.';
        }
        : mode === 'table-caption'
        ? (content: NoteNode) => validateNoteContent(content)
          || (new TextEncoder().encode(getNoteText({ content })).byteLength <= MAX_TABLE_METADATA_TEXT_BYTES
            ? null : 'Table caption is too long.')
        : mode === 'todo'
        ? (taskContent: NoteNode) => {
          const canonical = normalizeTaskEditorContent(taskContent);
          return canonical ? validateTodoContent(canonical) : 'To-do task content is invalid.';
        }
        : validateNoteContent
    })],
    content: initialContent as Content,
    editable,
    immediatelyRender: mode === 'note',
    shouldRerenderOnTransaction: false,
    editorProps: {
      handleDOMEvents: {
        copy: (view, event) => writeTodoTaskSelection(view, event, latest.current.todoTaskClipboard)
          || copyMentionSelection(view, event, { canPreserveMention: MENTION_EDITOR_MODES.has(mode) }),
        cut: (view, event) => {
          if (mode === 'todo' && latest.current.todoTaskCutPending) {
            event.preventDefault();
            return true;
          }
          const task = latest.current.todoTaskClipboard;
          if (mode === 'todo' && task && typeof latest.current.onTodoTaskCut === 'function'
              && isFullTodoTaskSelection(view) && !view.composing) {
            const failCut = (message: string) => {
              event.preventDefault();
              latest.current.onTodoTaskCutFailure?.(task.id, message);
            };
            const expectedContent = normalizeTaskEditorContent(view.state.doc.toJSON());
            if (!expectedContent) {
              failCut('The task could not be cut because its text is invalid. The row is unchanged.');
              return true;
            }
            if (!event.clipboardData) {
              failCut('The clipboard is unavailable. The row is unchanged.');
              return true;
            }
            let cutReference: CutReference | null = null;
            try { cutReference = latest.current.createTodoTaskCutReference?.({ content: expectedContent, completed: task.completed === true }) || null; }
            catch { /* Cut can proceed without assignment provenance. */ }
            if (!writeTodoTaskSelection(view, event, task, { includeAssignmentCopy: false, cutReference })) {
              failCut('The task could not be copied to the clipboard. The row is unchanged.');
              return true;
            }
            const expectedTask = { ...task.expectedTask, content: expectedContent };
            const isCurrentEditor = () => view.dom.isConnected && view.hasFocus()
              && latest.current.todoTaskClipboard?.id === task.id;
            Promise.resolve(latest.current.onTodoTaskCut({ taskId: task.id, expectedTask,
              ...(cutReference?.sourceMutationId ? { mutationId: cutReference.sourceMutationId } : {}), isCurrentEditor }))
              .then(accepted => {
                if (accepted && view.hasFocus() && view.dom.isConnected
                    && latest.current.todoTaskClipboard?.id === task.id) {
                  requestAnimationFrame(() => { if (view.hasFocus() && view.dom.isConnected) view.focus(); });
                }
              })
              .catch(error => latest.current.onTodoTaskCutFailure?.(task.id, error?.message || 'The task could not be cut. The row is unchanged.'));
            return true;
          }
          return copyMentionSelection(view, event, { canPreserveMention: MENTION_EDITOR_MODES.has(mode), cut: true });
        },
        paste: (view, event) => {
          if (mode === 'todo' && latest.current.todoTaskCutPending) {
            event.preventDefault();
            return true;
          }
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
        },
        beforeinput: (view, event) => {
          if (mode !== 'todo' || !latest.current.todoTaskCutPending) return false;
          event.preventDefault();
          event.stopPropagation();
          return true;
        },
        compositionstart: (view, event) => {
          if (mode !== 'todo' || !latest.current.todoTaskCutPending) return false;
          event.preventDefault();
          event.stopPropagation();
          return true;
        },
        drop: (view, event) => {
          if (mode !== 'todo' || !latest.current.todoTaskCutPending) return false;
          event.preventDefault();
          event.stopPropagation();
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
        'data-placeholder': placeholder || '',
        'aria-label': mode === 'todo' ? 'Task text' : mode === 'comment' ? 'Comment text' : mode === 'table' ? 'Table cell text' : mode === 'table-title' ? 'Table title' : mode === 'table-caption' ? 'Table caption' : 'Note text'
      },
      handleKeyDown: (_view, event) => {
        if (event.isComposing || event.keyCode === 229 || _view.composing) return false;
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
    onUpdate: ({ editor: current }: { editor: Editor }) => {
      const view = getMountedEditorView(current);
      if (!view || view.composing) return;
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
      latest.current.onChange?.(nextContent, getMeasuredEditorHeight(view.dom, mode));
    },
    onTransaction: ({ editor: current, transaction }: { editor: Editor; transaction: Transaction }) => {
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
    const view = getMountedEditorView(editor);
    if (!view) return;
    view.dispatch(editor.state.tr.setMeta(CANVAS_SEARCH_HIGHLIGHT_KEY, {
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
        const chunkText = chunk.text;
        editor.chain().focus('end').command(({ tr }: { tr: Transaction }) => {
          const { from, to } = tr.selection;
          tr.insertText(chunkText, from, to);
          return true;
        }).run();
      } else if (chunk.backspace) {
        editor.chain().focus('end').command(({ tr }: { tr: Transaction }) => {
          const selection = tr.selection;
          const nodeBefore = selection.$from.nodeBefore;
          if (!selection.empty || !nodeBefore?.isText) return false;
          const lastCharacter = Array.from<string>(nodeBefore.text || '').at(-1) ?? '';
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

  const closeCalloutPicker = useCallback((reason?: string) => {
    calloutPickerRef.current = null;
    setCalloutPicker(null);
    if (reason === 'escape' && editor?.isEditable) editor.commands.focus();
  }, [editor]);
  const openCalloutPickerAt = useCallback((position: number, anchor: HTMLElement) => {
    if (!editor || mode !== 'note' || !editable || !calloutAt(editor, position) || !(anchor instanceof HTMLElement)) return false;
    const selection = TextSelection.near(editor.state.doc.resolve(Math.min(position + 1, editor.state.doc.content.size)));
    const view = getMountedEditorView(editor);
    if (!view) return false;
    view.dispatch(editor.state.tr.setSelection(selection));
    const next = { position, anchor };
    calloutPickerRef.current = next;
    setCalloutPicker(next);
    return true;
  }, [editable, editor, mode]);
  const chooseCalloutIcon = useCallback((icon: string) => {
    const current = calloutPickerRef.current;
    if (!editor || !current || !calloutAt(editor, current.position)) {
      closeCalloutPicker('removed');
      return;
    }
    const node = editor.state.doc.nodeAt(current.position);
    const transaction = editor.state.tr.setNodeMarkup(current.position, undefined, { ...node?.attrs, icon });
    const nextPosition = transaction.mapping.map(current.position, 1);
    if (transaction.doc.nodeAt(nextPosition)?.type.name !== 'callout') {
      closeCalloutPicker('removed');
      return;
    }
    transaction.setSelection(TextSelection.near(transaction.doc.resolve(Math.min(nextPosition + 1, transaction.doc.content.size))));
    const view = getMountedEditorView(editor);
    if (!view) return;
    view.dispatch(transaction);
    editor.commands.focus();
    closeCalloutPicker('select');
  }, [closeCalloutPicker, editor]);

  useEffect(() => {
    if (!editor || mode !== 'note' || !editable) return undefined;
    const onCalloutIcon = (event: Event) => {
      // The extension sends this event with the editor, position and anchor.
      const detail = (event as CustomEvent<{ editor?: Editor; position: number; anchor: HTMLElement }>).detail;
      if (detail?.editor !== editor) return;
      openCalloutPickerAt(detail.position, detail.anchor);
    };
    window.addEventListener(NOTE_CALLOUT_ICON_EVENT, onCalloutIcon);
    return () => window.removeEventListener(NOTE_CALLOUT_ICON_EVENT, onCalloutIcon);
  }, [editable, editor, mode, openCalloutPickerAt]);

  useEffect(() => {
    if (!editor || !calloutPicker) return undefined;
    const mapPosition = ({ transaction }: { transaction: Transaction }) => {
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
      if (getMountedEditorView(editor)?.composing) return false;
      return trackEditorFinish(editor, latest.current.onFinish?.(), itemPresentationKey);
    };
  }, [editor, itemPresentationKey, trackEditorFinish]);

  useEffect(() => { editor?.setEditable(editable, false); }, [editable, editor]);

  useEffect(() => {
    if (!focusOnMount) {
      focusRequestHandledRef.current = false;
      return;
    }
    const view = getMountedEditorView(editor);
    if (focusRequestHandledRef.current || !editable || !editor || !editor.isEditable || !view || view.composing) return;
    const activeElement = document.activeElement;
    const isCommentTrigger = activeElement instanceof Element
      && Boolean(activeElement.closest('[data-attached-comment-request], [data-comment-editor-focus-trigger]'));
    const isEditorFocused = activeElement === view.dom || view.dom.contains(activeElement);
    if (activeElement !== document.body && activeElement !== document.documentElement
        && !isCommentTrigger && !isEditorFocused) {
      focusRequestHandledRef.current = true;
      return;
    }
    focusRequestHandledRef.current = true;
    editor.commands.focus('end');
  }, [editable, editor, focusOnMount]);

  useLayoutEffect(() => {
    if (!editor || !itemPresentationKey) return undefined;
    const mountedView = getMountedEditorView(editor);
    const captureComposition = (view = getMountedEditorView(editor)) => {
      if (!view?.composing || !view.dom) return false;
      const dom = view.dom;
      const domText = typeof dom.innerText === 'string' ? dom.innerText : dom.textContent || '';
      if (mode === 'comment') {
        let content = editor.getJSON();
        try { content = ProseMirrorDOMParser.fromSchema(editor.schema).parse(dom).toJSON(); } catch { /* Keep the editor document if the live DOM cannot be parsed. */ }
        return latest.current.onCompositionDraft?.({ content, domText }) === true;
      }
      if (!['note', 'todo', 'table'].includes(mode) || !saveEditorDraft) return false;
      let identity;
      try { identity = JSON.parse(itemPresentationKey); } catch { return false; }
      if (!Array.isArray(identity) || typeof identity[0] !== 'string'
          || (identity[1] !== 'item' && identity[1] !== 'nested')) return false;
      const nested = identity[1] === 'nested';
      const containerId = nested ? identity[2] : null;
      const itemId = nested ? identity[3] : identity[2];
      if (typeof itemId !== 'string' || (nested && typeof containerId !== 'string')) return false;
      saveEditorDraft({
        boardScope: identity[0], containerId, itemId, baseContent: editor.getJSON(), domText,
        sourceSignature: JSON.stringify(sourceDataRef.current || null),
        ...(mode === 'todo' && typeof recoveryTaskId === 'string'
          ? { editorKind: 'todo', taskId: recoveryTaskId } : {}),
        ...(mode === 'table' && typeof recoveryRowId === 'string' && typeof recoveryColumnId === 'string'
          ? { editorKind: 'table', rowId: recoveryRowId, columnId: recoveryColumnId } : {})
      });
      return true;
    };
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (mode !== 'comment' || typeof latest.current.onCompositionDraft !== 'function'
          || !getMountedEditorView(editor)?.composing || captureComposition()) return;
      event.preventDefault();
      event.returnValue = '';
    };
    const pageHide = () => {
      if (mode === 'comment' && typeof latest.current.onCompositionDraft === 'function') captureComposition();
    };
    if (mode === 'comment' && typeof latest.current.onCompositionDraft === 'function') {
      window.addEventListener('beforeunload', beforeUnload);
      window.addEventListener('pagehide', pageHide);
    }
    return () => {
      captureComposition(mountedView);
      if (mode === 'comment' && typeof latest.current.onCompositionDraft === 'function') {
        window.removeEventListener('beforeunload', beforeUnload);
        window.removeEventListener('pagehide', pageHide);
      }
    };
  }, [editor, itemPresentationKey, mode, recoveryTaskId, recoveryRowId, recoveryColumnId, saveEditorDraft]);

  useEffect(() => {
    if (!editor) return undefined;
    registerEditor(editor, {
      mode,
      itemPresentationKey,
      activeRecoveryScopeKey: mode === 'comment' ? activeRecoveryScopeKey : null,
      onSetTitle: mode === 'todo' ? () => latest.current.onSetTitle?.() : null,
      titleVisible: mode === 'todo' && titleVisible,
      onFinish: () => finishEditorRef.current?.(),
      onSetDueDate: mode === 'todo' ? (anchor?: HTMLElement) => latest.current.onSetDueDate?.(anchor) : null
    });
    return () => { unregisterEditor(editor); };
  }, [activeRecoveryScopeKey, editor, itemPresentationKey, mode, registerEditor, titleVisible, unregisterEditor]);

  useLayoutEffect(() => {
    const view = getMountedEditorView(editor);
    if (!editor || mode !== 'note' || !view?.dom?.isConnected) return undefined;
    const requestedOrdinal = initialCalloutRequestRef.current;
    if (typeof requestedOrdinal !== 'number' || !Number.isInteger(requestedOrdinal)) {
      editor.commands.focus('end');
      return undefined;
    }
    const openRequestedCallout = () => {
      // Keep the request until this frame runs. StrictMode can cancel the first
      // effect frame during its setup/cleanup check.
      initialCalloutRequestRef.current = null;
      const position = findCalloutPosition(editor, requestedOrdinal);
      const nodeDOM = position !== null ? view.nodeDOM(position) : null;
      const anchor = nodeDOM instanceof Element ? nodeDOM.querySelector('.note-callout-icon') : null;
      if (position !== null && anchor instanceof HTMLElement) openCalloutPickerAt(position, anchor);
      else editor.commands.focus('end');
      latest.current.onCalloutPickerRequestHandled?.();
    };
    const frame = requestAnimationFrame(openRequestedCallout);
    return () => cancelAnimationFrame(frame);
  }, [editor, mode, openCalloutPickerAt]);

  useEffect(() => {
    const view = getMountedEditorView(editor);
    if (!editor || mode === 'note' || mode === 'comment' || !latest.current.editable || !editor.isEditable || !view || view.composing) return undefined;
    editor.commands.focus('end');
    return undefined;
  }, [editor, mode]);

  useEffect(() => {
    const dom = getMountedEditorView(editor)?.dom;
    if (!editor || mode !== 'note' || !dom?.isConnected || editor.isFocused) return undefined;
    const activeElement = dom.ownerDocument.activeElement;
    if (activeElement && activeElement !== dom.ownerDocument.body
        && activeElement !== dom.ownerDocument.documentElement
        && activeElement !== dom && !dom.contains(activeElement)) return undefined;
    editor.commands.focus();
    return undefined;
  }, [editor, mode]);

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
      if (getMountedEditorView(editor)?.composing) pendingContentRef.current = nextContent;
      else {
        allowingTaskCutSyncRef.current = true;
        try { editor.commands.setContent(nextContent as Content, { emitUpdate: false }); }
        finally { allowingTaskCutSyncRef.current = false; }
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
    
    const handleBlur = (payload: {event?: FocusEvent} = {}) => {
      const nextTarget = payload.event?.relatedTarget;
      if (nextTarget instanceof Element && nextTarget.closest?.('[data-note-toolbar], [data-note-link-popover]')) return;
      queueMicrotask(() => {
        if (!mounted || !getMountedEditorView(editor)?.dom?.isConnected) return;
        const active = document.activeElement;
        if (editor.isFocused || active?.closest?.('[data-note-toolbar], [data-note-link-popover]')) return;
        finishEditorRef.current?.();
      });
    };
    editor.on('blur', handleBlur);
    return () => { mounted = false; editor.off('blur', handleBlur); };
  }, [editor]);

  useEffect(() => {
    const view = getMountedEditorView(editor);
    if (!editor || !view) return undefined;
    const measure = () => {
      const currentView = getMountedEditorView(editor);
      const element = currentView?.dom;
      if (element?.isConnected && currentView && !currentView.composing) {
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
    observer.observe(view.dom);
    const finishComposition = () => {
      const currentView = getMountedEditorView(editor);
      if (!currentView?.dom?.isConnected) return;
      reportEmptyTextStyle(editor);
      const pending = pendingContentRef.current;
      pendingContentRef.current = null;
      if (pending && JSON.stringify(pending) !== lastEmittedJSONRef.current && !equalJSON(editor.getJSON(), pending)) {
        editor.commands.setContent(pending as Content, { emitUpdate: false });
        lastEmittedJSONRef.current = JSON.stringify(pending);
      } else {
        const rawContent = editor.getJSON();
        const content = mode === 'table-title'
          ? currentEditorValue(editor, mode)
          : mode === 'todo' ? normalizeTaskEditorContent(rawContent) : rawContent;
        if (!content) return;
        lastEmittedJSONRef.current = JSON.stringify(rawContent);
        latest.current.onChange?.(content, getMeasuredEditorHeight(currentView.dom, mode), 'document');
      }
    };
    view.dom.addEventListener('compositionend', finishComposition);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      view.dom.removeEventListener('compositionend', finishComposition);
    };
  }, [editor, mode, reportEmptyTextStyle]);

  return (
    <div className="w-full min-w-0">
      <EditorContent editor={editor} className={`w-full min-w-0 ${mode === 'todo' ? 'todo-task-editor' : ''}`} />
      {mentionPicker.popup}
      {calloutPicker && <CalloutIconPicker anchor={calloutPicker.anchor}
        selectedIcon={getCalloutIcon(editor?.state.doc.nodeAt(calloutPicker.position)?.attrs.icon)}
        onSelect={chooseCalloutIcon} onClose={closeCalloutPicker} />}
      {hasValidationError && <p className="mt-1 text-xs text-danger-text" role="alert" aria-live="assertive">This change is too large or uses unsupported formatting.</p>}
    </div>
  );
}
