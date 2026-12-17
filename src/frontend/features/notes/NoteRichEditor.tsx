import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import type { Editor, Content } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { DOMParser as ProseMirrorDOMParser, Slice, type Node as PMNode, type Schema } from '@tiptap/pm/model';
import type { EditorView } from '@tiptap/pm/view';
import { Plugin, PluginKey, TextSelection, type Transaction } from '@tiptap/pm/state';
import { createNoteContent, getNoteContent, getNoteText, isPlainTextNoteWithinLimits, validateNoteContent } from '../../../shared/domain/noteContent';
import { isValidTaskDue } from '../../../shared/domain/taskDueDate';
import { MAX_ITEM_DATA_BYTES } from '../../../shared/domain/limits';
import { createTodoContent, validateTodoContent, type TaskDue } from '../../../shared/domain/todoContent';
import { MAX_TABLE_METADATA_TEXT_BYTES } from '../../../shared/domain/tableContent';
import { TODO_TASK_COPY_MIME, TODO_TASK_CUT_MIME } from '../../../shared/domain/clipboardTypes';
import { getTableCellTextStyle, normalizeTableCellTextStyle } from '../../../shared/domain/tableTextStyle';
import { getCalloutIcon } from '../../../shared/domain/noteCallout';
import { flattenTaskPasteSlice } from '../../../cards/todo/taskPaste';
import { NoteContentGuard, sanitizePastedNoteHTML } from './NoteContentGuard';
import { useNoteEditing } from './useNoteEditing';
import { useEditorDraftRecovery } from './editorDraftRecovery';
import { useMentionPicker } from '../mentions/useMentionPicker';
import type { NoteClickPoint } from './useSelectedNoteClick';
import { getMountedEditorView } from './getMountedEditorView';
import { NOTE_CALLOUT_ICON_EVENT } from './noteEditorExtensions';
import { CANVAS_SEARCH_HIGHLIGHT_KEY } from './CanvasSearchHighlight';
import { mentionEditorExtensions, noteEditorExtensions, todoEditorExtensions } from './noteEditorSchema';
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
  if (mode === 'note' && element.closest('.mila-note-card-typography')) {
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

function getPlainTitleParagraph(content: NoteNode | null | undefined): NoteNode | null {
  const paragraph = content?.type === 'doc' && Array.isArray(content.content) && content.content.length === 1
    ? content.content[0]
    : null;
  if (paragraph?.type !== 'paragraph' || (paragraph.attrs && Object.keys(paragraph.attrs).length)) return null;
  return paragraph;
}

function plainTitleNodeText(node: NoteNode | null | undefined): string | null {
  if (node?.type === 'hardBreak' && !node.attrs) return '\n';
  if (node?.type === 'text' && typeof node.text === 'string' && !node.marks && !node.attrs) return node.text;
  return null;
}

function getPlainTitleText(content: NoteNode | null | undefined): string | null {
  const paragraph = getPlainTitleParagraph(content);
  if (!paragraph) return null;
  let value = '';
  for (const node of paragraph.content || []) {
    const text = plainTitleNodeText(node);
    if (text === null) return null;
    value += text;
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

function currentEditorValue(editor: Editor, mode: string, content = editor.getJSON()) {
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
  if (left === right) return true;
  try { return JSON.stringify(left) === JSON.stringify(right); }
  catch { return false; }
}

function singleParagraphContent(inlineNodes: unknown): NoteNode {
  const content: NoteNode[] = Array.isArray(inlineNodes) ? inlineNodes.map((node: { toJSON?: () => NoteNode } & NoteNode) => node.toJSON ? node.toJSON() : node) : [];
  return { type: 'doc', content: [{ type: 'paragraph', ...(content.length ? { content } : {}) }] };
}

function hasPlainTaskParagraphAttrs(attrs: Record<string, unknown> | undefined) {
  if (!attrs) return true;
  if (Object.keys(attrs).some(key => !['size', 'textAlign'].includes(key))) return false;
  if (attrs.size !== undefined && attrs.size !== 'normal') return false;
  return attrs.textAlign === undefined || attrs.textAlign === null || attrs.textAlign === 'left';
}

function normalizeTaskEditorContent(value: NoteNode | null | undefined): NoteNode | null {
  if (!value || value.type !== 'doc' || !Array.isArray(value.content) || value.content.length !== 1) return null;
  const [paragraph] = value.content;
  if (!paragraph || paragraph.type !== 'paragraph' || !Array.isArray(paragraph.content) && paragraph.content !== undefined) return null;
  if (!hasPlainTaskParagraphAttrs(paragraph.attrs)) return null;
  return singleParagraphContent(paragraph.content || []);
}

function validateTaskEditorContent(content: NoteNode) {
  const canonical = normalizeTaskEditorContent(content);
  return canonical ? validateTodoContent(canonical) : 'To-do task content is invalid.';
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

function setClipboardPacket(clipboard: DataTransfer, mime: string, packet: unknown) {
  const payload = JSON.stringify(packet);
  if (new TextEncoder().encode(payload).byteLength <= MAX_ITEM_DATA_BYTES) clipboard.setData(mime, payload);
}

function copyMentionSelection(view: EditorView, event: ClipboardEvent, { canPreserveMention, cut = false }: { canPreserveMention: boolean; cut?: boolean }) {
  if (!canPreserveMention || !event.clipboardData) return false;
  const slice = view.state.selection.content();
  if (!selectionContainsMention(slice)) return false;

  try {
    const { dom, text } = view.serializeForClipboard(slice);
    const clipboard = event.clipboardData;
    const packet = { version: 1, slice: slice.toJSON() };
    clipboard.clearData();
    clipboard.setData('text/html', dom.innerHTML);
    clipboard.setData('text/plain', text);
    setClipboardPacket(clipboard, INTERNAL_NOTE_CLIPBOARD_MIME, packet);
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

function buildTaskClipboardHTML(task: TodoClipboardTask, innerHTML: string) {
  const itemId = typeof task.id === 'string' && /^[0-9A-Za-z_-]{1,128}$/.test(task.id) ? task.id : '';
  const due = todoTaskDueAttribute(task.due);
  const checked = task.completed === true ? 'true' : 'false';
  const dueAttribute = due === null ? '' : ` data-mn-task-due-date="${due.replaceAll('&', '&amp;').replaceAll('"', '&quot;')}"`;
  return `<ul data-type="taskList"><li data-type="taskItem" data-task-id="${itemId}" data-checked="${checked}" data-mn-task-show-due-date="${task.showDueDate === true}" data-mn-task-show-assignments="${task.showAssignments === true}"${dueAttribute}><label><input type="checkbox"${task.completed === true ? ' checked="checked"' : ''}><span></span></label><div>${innerHTML}</div></li></ul>`;
}

function getAssignmentCopySource(task: TodoClipboardTask, includeAssignmentCopy: boolean) {
  const source = task.assignmentCopySource;
  if (!includeAssignmentCopy || task.showAssignments !== true || !source) return null;
  const hasAssignees = Array.isArray(source.expectedAssigneeIds) && source.expectedAssigneeIds.length;
  return hasAssignees && source.expectedTaskContent && source.expectedCompleted !== undefined ? source : null;
}

function writeTodoTaskSelection(view: EditorView, event: ClipboardEvent, task: TodoClipboardTask | null | undefined, { includeAssignmentCopy = true, cutReference = null }: { includeAssignmentCopy?: boolean; cutReference?: CutReference | null } = {}) {
  if (!task || !event.clipboardData || !isFullTodoTaskSelection(view)) return false;
  const slice = view.state.selection.content();
  try {
    const { dom, text } = view.serializeForClipboard(slice);
    const html = buildTaskClipboardHTML(task, dom.innerHTML);
    const packet = { version: 1, slice: slice.toJSON() };
    const clipboard = event.clipboardData;
    clipboard.clearData();
    clipboard.setData('text/html', html);
    clipboard.setData('text/plain', text);
    if (selectionContainsMention(slice)) setClipboardPacket(clipboard, INTERNAL_NOTE_CLIPBOARD_MIME, packet);
    const assignmentSource = getAssignmentCopySource(task, includeAssignmentCopy);
    if (assignmentSource) setClipboardPacket(clipboard, TODO_TASK_COPY_MIME, { version: 1, ...assignmentSource });
    if (cutReference) setClipboardPacket(clipboard, TODO_TASK_CUT_MIME, { version: 1, ...cutReference });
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


interface NoteRichEditorProps {data?: unknown, content?: NoteNode | string | null, value?: unknown, placeholder?: string, mode?: 'note'|'todo'|'comment'|'table'|'table-title'|'table-caption'|'link-caption', editable?: boolean, measureHeight?: boolean, focusOnMount?: boolean, shouldFocusOnMount?: () => boolean, takePendingText?: () => string, focusPoint?: NoteClickPoint | null, itemPresentationKey?: string | null, recoveryPresentationKey?: string, activeRecoveryScopeKey?: string|null, recoveryTaskId?: string|null, recoveryRowId?: string|null, recoveryColumnId?: string|null, recoverySourceData?: ItemData, searchQuery?: string|null, searchMode?: 'phrase'|'word', onChange?(content: NoteNode | string, height?: number, reason?: 'document'|'measure'): void, onCompositionDraft?: (snapshot:{content:object,domText:string}) => boolean, onFinish?: () => void, onEscape?: () => void, onSubmit?: () => void, onNavigateCell?: (direction: number) => void, onEmptyBackspace?: () => boolean|void, emptyBackspaceBehavior?: 'native-caption'|'native-comment', initialInput?: {sessionId: number, chunks: Array<{sequence: number, text?: string, backspace?: boolean}>}|null, onInitialInputConsumed?: (sessionId: number, sequence: number) => void, onEmptyEnter?: () => void, onSplit?(before: NoteNode, after: NoteNode): void, onIndent?: () => void, onOutdent?: () => void, onSetTitle?: () => void, onAddTitle?: () => void, onAssignTask?: () => void, titleVisible?: boolean, onSetDueDate?: (anchor?: HTMLElement) => void, todoTaskClipboard?: TodoClipboardTask|null, todoTaskCutPending?: boolean, createTodoTaskCutReference?: (details:{content:object,completed:boolean})=>CutReference|null, onTodoTaskCut?: (request: {taskId:string,expectedTask:object,mutationId?:string,isCurrentEditor:()=>boolean}) => Promise<boolean>|boolean, onTodoTaskCutFailure?: (taskId:string,message:string)=>void, calloutPickerRequest?: number|null, onCalloutPickerRequestHandled?: () => void, emptyTextStyle?: {bold:boolean,textColor:string|null,highlight:string|null}, onEmptyTextStyleChange?: (style:{bold:boolean,textColor:string|null,highlight:string|null}) => void}

const EDITOR_PROP_DEFAULTS = {
  mode: 'note',
  editable: true,
  focusOnMount: false,
  itemPresentationKey: null,
  activeRecoveryScopeKey: null,
  recoveryTaskId: null,
  recoveryRowId: null,
  recoveryColumnId: null,
  searchQuery: null,
  searchMode: 'word',
  initialInput: null,
  titleVisible: false,
  todoTaskClipboard: null,
  todoTaskCutPending: false,
  calloutPickerRequest: null
} satisfies Partial<NoteRichEditorProps>;

type ResolvedEditorProps = Omit<NoteRichEditorProps, keyof typeof EDITOR_PROP_DEFAULTS> & {
  [K in keyof typeof EDITOR_PROP_DEFAULTS]-?: Exclude<NoteRichEditorProps[K], undefined>;
};

/** Applies the default for each prop that is undefined. */
function resolveEditorProps(props: NoteRichEditorProps): ResolvedEditorProps {
  const resolved: Record<string, unknown> = { ...props };
  for (const [key, fallback] of Object.entries(EDITOR_PROP_DEFAULTS)) {
    if (resolved[key] === undefined) resolved[key] = fallback;
  }
  return resolved as ResolvedEditorProps;
}

type EditorMode = NonNullable<NoteRichEditorProps['mode']>;

/** The newest props that editor callbacks read without re-creating the editor. */
type EditorLatest = Pick<NoteRichEditorProps, 'measureHeight' | 'onChange' | 'onCompositionDraft' | 'onFinish' | 'onEscape' | 'onSubmit' | 'onNavigateCell' | 'onEmptyBackspace' | 'onInitialInputConsumed' | 'onEmptyEnter' | 'onSplit' | 'onIndent' | 'onOutdent' | 'onSetTitle' | 'onAddTitle' | 'onAssignTask' | 'onSetDueDate' | 'todoTaskClipboard' | 'todoTaskCutPending' | 'createTodoTaskCutReference' | 'onTodoTaskCut' | 'onTodoTaskCutFailure' | 'onEmptyTextStyleChange' | 'onCalloutPickerRequestHandled' | 'editable'>;

interface ClipboardContext {
  mode: EditorMode;
  latest: { current: EditorLatest };
  rejectedPasteRef: { current: boolean };
  acceptTaskPaste: (slice: Slice | undefined, schema: Schema) => Slice;
  reportValidationError: (error: unknown) => void;
}

interface KeyDownContext {
  editor: Editor;
  mode: EditorMode;
  editable: boolean;
  emptyBackspaceBehavior: NoteRichEditorProps['emptyBackspaceBehavior'];
  stopEscapePropagation?: boolean;
  latest: { current: EditorLatest };
  mentionKeyHandlerRef: { current: ((event: KeyboardEvent) => boolean) | null };
  finishEditorRef: { current: (() => unknown) | null };
}

type KeyResult = boolean | undefined;

const EDITOR_ARIA_LABELS: Record<string, string> = {
  todo: 'Task text',
  comment: 'Comment text',
  table: 'Table cell text',
  'table-title': 'Table title',
  'table-caption': 'Table caption',
  'link-caption': 'Link caption'
};

const ESCAPE_STOP_MODES = new Set<string>(['comment', 'table', 'table-title', 'table-caption']);

function validateTableTitleContent(content: NoteNode) {
  const text = getPlainTitleText(content);
  return text !== null && isPlainTextNoteWithinLimits(text)
    && new TextEncoder().encode(text).byteLength <= MAX_TABLE_METADATA_TEXT_BYTES
    ? null : 'Table title is invalid or too long.';
}

function validateTableCaptionContent(content: NoteNode) {
  return validateNoteContent(content)
    || (new TextEncoder().encode(getNoteText({ content })).byteLength <= MAX_TABLE_METADATA_TEXT_BYTES
      ? null : 'Table caption is too long.');
}

function getContentValidator(mode: EditorMode) {
  if (mode === 'table-title') return validateTableTitleContent;
  if (mode === 'table-caption') return validateTableCaptionContent;
  if (mode === 'todo') return validateTaskEditorContent;
  return validateNoteContent;
}

function getBaseExtensions(mode: EditorMode) {
  if (mode === 'table-title') return tableTitleExtensions;
  if (mode === 'todo') return todoEditorExtensions;
  return mode === 'note' ? noteEditorExtensions : mentionEditorExtensions;
}

function rejectPaste({ rejectedPasteRef, reportValidationError }: ClipboardContext, message: string) {
  rejectedPasteRef.current = true;
  reportValidationError(message);
  return Slice.empty;
}

function transformPastedEditorHTML(context: ClipboardContext, html: string) {
  const { mode, rejectedPasteRef, reportValidationError } = context;
  if (mode === 'table-title') return titlePasteHTML(html, reportValidationError, rejectedPasteRef);
  if (mode === 'todo' && typeof html === 'string'
    && new TextEncoder().encode(html).byteLength > MAX_ITEM_DATA_BYTES) {
    rejectPaste(context, 'Pasted content exceeds the allowed size.');
    return '';
  }
  return sanitizePastedNoteHTML(html);
}

function parseEditorClipboardText(context: ClipboardContext, text: string, view: EditorView) {
  if (context.mode === 'table-title') {
    if (!isPlainTextNoteWithinLimits(text) || new TextEncoder().encode(text).byteLength > MAX_TABLE_METADATA_TEXT_BYTES) {
      return rejectPaste(context, 'Pasted title exceeds the allowed size.');
    }
    return Slice.maxOpen(view.state.schema.nodeFromJSON(createPlainTitleContent(text)).content);
  }
  if (!isPlainTextNoteWithinLimits(text)) return rejectPaste(context, 'Pasted content exceeds the allowed size.');
  return Slice.maxOpen(view.state.schema.nodeFromJSON(createTodoContent(text)).content);
}

function parseInternalPastePacket(payload: string, schema: Schema) {
  if (new TextEncoder().encode(payload).byteLength > MAX_ITEM_DATA_BYTES) throw new Error('Pasted content exceeds the allowed size.');
  const packet = JSON.parse(payload);
  if (!packet || packet.version !== 1 || !packet.slice
      || Object.keys(packet).some(key => !['version', 'slice'].includes(key))) throw new Error('Pasted content is invalid.');
  const slice = Slice.fromJSON(schema, packet.slice);
  if (!selectionContainsMention(slice)) throw new Error('Pasted content is invalid.');
  return slice;
}

function applyInternalPaste(context: ClipboardContext, view: EditorView, payload: string) {
  const { mode, rejectedPasteRef, acceptTaskPaste, reportValidationError } = context;
  let slice: Slice | undefined = parseInternalPastePacket(payload, view.state.schema);
  if (mode === 'todo') {
    slice = acceptTaskPaste(slice, view.state.schema);
    if (!slice || rejectedPasteRef.current) {
      rejectedPasteRef.current = false;
      return;
    }
  }
  const transaction = view.state.tr.replaceSelection(slice);
  const nextContent = transaction.doc.toJSON();
  const validationError = mode === 'todo' ? validateTaskEditorContent(nextContent) : validateNoteContent(nextContent);
  if (validationError) {
    reportValidationError(validationError);
    return;
  }
  view.dispatch(transaction.scrollIntoView());
}

function readInternalClipboardPayload(event: ClipboardEvent) {
  try { return event.clipboardData?.getData(INTERNAL_NOTE_CLIPBOARD_MIME) || ''; } catch { return null; }
}

function handleEditorPaste(context: ClipboardContext, view: EditorView, event: ClipboardEvent) {
  const { mode, latest, rejectedPasteRef, reportValidationError } = context;
  if (mode === 'todo' && latest.current.todoTaskCutPending) {
    event.preventDefault();
    return true;
  }
  rejectedPasteRef.current = false;
  if (!MENTION_EDITOR_MODES.has(mode)) return false;
  const payload = readInternalClipboardPayload(event);
  if (!payload) return false;
  event.preventDefault();
  try {
    applyInternalPaste(context, view, payload);
  } catch {
    reportValidationError('Pasted content is invalid.');
  }
  return true;
}

function createTaskCutReference(latest: { current: EditorLatest }, content: NoteNode, task: TodoClipboardTask) {
  try { return latest.current.createTodoTaskCutReference?.({ content, completed: task.completed === true }) || null; }
  catch { return null; /* Cut can proceed without assignment provenance. */ }
}

function requestTaskCut(latest: { current: EditorLatest }, view: EditorView, task: TodoClipboardTask, expectedContent: NoteNode, cutReference: CutReference | null) {
  const expectedTask = { ...task.expectedTask, content: expectedContent };
  const isCurrentEditor = () => view.dom.isConnected && view.hasFocus()
    && latest.current.todoTaskClipboard?.id === task.id;
  Promise.resolve(latest.current.onTodoTaskCut?.({ taskId: task.id, expectedTask,
    ...(cutReference?.sourceMutationId ? { mutationId: cutReference.sourceMutationId } : {}), isCurrentEditor }))
    .then(accepted => {
      if (accepted && isCurrentEditor()) {
        requestAnimationFrame(() => { if (view.hasFocus() && view.dom.isConnected) view.focus(); });
      }
    })
    .catch(error => latest.current.onTodoTaskCutFailure?.(task.id, error?.message || 'The task could not be cut. The row is unchanged.'));
}

function cutTodoTask({ latest }: ClipboardContext, view: EditorView, event: ClipboardEvent, task: TodoClipboardTask) {
  const failCut = (message: string) => {
    event.preventDefault();
    latest.current.onTodoTaskCutFailure?.(task.id, message);
    return true;
  };
  const expectedContent = normalizeTaskEditorContent(view.state.doc.toJSON());
  if (!expectedContent) return failCut('The task could not be cut because its text is invalid. The row is unchanged.');
  if (!event.clipboardData) return failCut('The clipboard is unavailable. The row is unchanged.');
  const cutReference = createTaskCutReference(latest, expectedContent, task);
  if (!writeTodoTaskSelection(view, event, task, { includeAssignmentCopy: false, cutReference })) {
    return failCut('The task could not be copied to the clipboard. The row is unchanged.');
  }
  requestTaskCut(latest, view, task, expectedContent, cutReference);
  return true;
}

function handleEditorCut(context: ClipboardContext, view: EditorView, event: ClipboardEvent) {
  const { mode, latest } = context;
  if (mode === 'todo' && latest.current.todoTaskCutPending) {
    event.preventDefault();
    return true;
  }
  const task = latest.current.todoTaskClipboard;
  if (mode === 'todo' && task && typeof latest.current.onTodoTaskCut === 'function'
      && isFullTodoTaskSelection(view) && !view.composing) {
    return cutTodoTask(context, view, event, task);
  }
  return copyMentionSelection(view, event, { canPreserveMention: MENTION_EDITOR_MODES.has(mode), cut: true });
}

function blockWhileTaskCutPending({ mode, latest }: ClipboardContext, event: Event) {
  if (mode !== 'todo' || !latest.current.todoTaskCutPending) return false;
  event.preventDefault();
  event.stopPropagation();
  return true;
}

const hasNoModifiers = (event: KeyboardEvent) => !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey;
const isPlainEnter = (event: KeyboardEvent) => event.key === 'Enter' && hasNoModifiers(event);
const isPlainBackspace = (event: KeyboardEvent) => event.key === 'Backspace' && hasNoModifiers(event);

function consumeKey(event: KeyboardEvent) {
  event.preventDefault();
  event.stopPropagation();
}

function handleNativeEmptyBackspace({ editor, editable, emptyBackspaceBehavior, latest }: KeyDownContext, event: KeyboardEvent): KeyResult {
  if (!editable || (event.key !== 'Backspace' && event.key !== 'Delete')) return undefined;
  if (emptyBackspaceBehavior === 'native-caption' && isNativeEmptyCaptionDocument(editor)) {
    consumeKey(event);
    latest.current.onEmptyBackspace?.();
    return true;
  }
  const modifierCount = Number(event.shiftKey) + Number(event.altKey) + Number(event.ctrlKey) + Number(event.metaKey);
  if (emptyBackspaceBehavior === 'native-comment' && modifierCount <= 1 && isNativeEmptyCommentDocument(editor)) {
    if (latest.current.onEmptyBackspace?.() !== true) return false;
    consumeKey(event);
    return true;
  }
  return undefined;
}

function handleTableTitleKey({ mode, finishEditorRef }: KeyDownContext, event: KeyboardEvent): KeyResult {
  if (mode !== 'table-title' || !isPlainEnter(event)) return undefined;
  consumeKey(event);
  finishEditorRef.current?.();
  return true;
}

function isEmptyCellSelectAll(editor: Editor, event: KeyboardEvent) {
  if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== 'a') return false;
  const doc = editor?.state.doc;
  return doc?.childCount === 1 && doc.firstChild?.type.name === 'paragraph' && doc.firstChild.content.size === 0;
}

function handleTableKey({ editor, mode, latest, finishEditorRef }: KeyDownContext, event: KeyboardEvent): KeyResult {
  if (mode !== 'table') return undefined;
  if (isEmptyCellSelectAll(editor, event)) {
    // There is no text to select. Keep the cell's stored typing mark intact.
    consumeKey(event);
    return true;
  }
  if (event.key === 'Tab') {
    consumeKey(event);
    latest.current.onNavigateCell?.(event.shiftKey ? -1 : 1);
    return true;
  }
  if (!isPlainEnter(event)) return undefined;
  consumeKey(event);
  finishEditorRef.current?.();
  return true;
}

function handleCommentKey({ mode, latest }: KeyDownContext, event: KeyboardEvent): KeyResult {
  if (mode !== 'comment' || !isPlainEnter(event)) return undefined;
  consumeKey(event);
  latest.current.onSubmit?.();
  return true;
}

function splitTodoTask({ editor, latest }: KeyDownContext) {
  if (!editorHasText(editor)) {
    latest.current.onEmptyEnter?.();
    return;
  }
  const split = splitTaskAtSelection(editor);
  if (split) latest.current.onSplit?.(...split);
}

function handleTodoKey(context: KeyDownContext, event: KeyboardEvent): KeyResult {
  const { editor, mode, latest } = context;
  if (mode !== 'todo') return undefined;
  const { onAddTitle, onSetDueDate, onAssignTask, editable } = latest.current;
  const command = event.ctrlKey || event.metaKey;
  if (editable && event.altKey && !command && !event.shiftKey && event.key === 'Enter' && onAddTitle) {
    consumeKey(event);
    if (!event.repeat) onAddTitle();
    return true;
  }
  if (editable && command && !event.altKey && event.shiftKey) {
    const dueDateKey = event.code === 'Digit1' || event.key === '1' || event.key === '!';
    const assignmentKey = event.code === 'Digit2' || event.key === '2' || event.key === '@';
    if (dueDateKey || assignmentKey) {
      consumeKey(event);
      if (!event.repeat) {
        if (dueDateKey) onSetDueDate?.(editor.view.dom);
        else onAssignTask?.();
      }
      return true;
    }
  }
  if (event.key === 'Tab') {
    event.preventDefault();
    (event.shiftKey ? latest.current.onOutdent : latest.current.onIndent)?.();
    return true;
  }
  if (isPlainEnter(event)) {
    event.preventDefault();
    splitTodoTask(context);
    return true;
  }
  if (isPlainBackspace(event) && !editorHasText(editor)) {
    event.preventDefault();
    latest.current.onEmptyBackspace?.();
    return true;
  }
  return undefined;
}

function handleEscapeKey({ mode, latest, finishEditorRef, stopEscapePropagation }: KeyDownContext, event: KeyboardEvent): KeyResult {
  if (event.key !== 'Escape') return undefined;
  event.preventDefault();
  if (stopEscapePropagation || ESCAPE_STOP_MODES.has(mode)) event.stopPropagation();
  if (latest.current.onEscape) latest.current.onEscape();
  else finishEditorRef.current?.();
  return true;
}

function handleEmptyBackspaceKey({ editor, mode, emptyBackspaceBehavior, latest }: KeyDownContext, event: KeyboardEvent): KeyResult {
  if (emptyBackspaceBehavior === 'native-caption' || emptyBackspaceBehavior === 'native-comment') return false;
  if (!isPlainBackspace(event) || editorHasText(editor)) return false;
  event.preventDefault();
  if (mode === 'note' && editor.commands.undoInputRule()) return true;
  latest.current.onEmptyBackspace?.();
  return true;
}

const KEY_DOWN_HANDLERS = [
  handleNativeEmptyBackspace,
  handleTableTitleKey,
  handleTableKey,
  handleCommentKey,
  handleTodoKey,
  handleEscapeKey,
  handleEmptyBackspaceKey
];

function handleEditorKeyDown(context: KeyDownContext, view: EditorView, event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || view.composing) return false;
  if (context.mentionKeyHandlerRef.current?.(event)) return true;
  for (const handler of KEY_DOWN_HANDLERS) {
    const result = handler(context, event);
    if (result !== undefined) return result;
  }
  return false;
}

function parseRecoveryIdentity(key: string) {
  let identity;
  try { identity = JSON.parse(key); } catch { return null; }
  if (!Array.isArray(identity) || typeof identity[0] !== 'string' || !identity[0]
      || (identity[1] !== 'item' && identity[1] !== 'nested')) return null;
  const nested = identity[1] === 'nested';
  const containerId = nested ? identity[2] : null;
  const itemId = nested ? identity[3] : identity[2];
  if (identity.length !== (nested ? 4 : 3) || typeof itemId !== 'string' || !itemId
      || (nested && (typeof containerId !== 'string' || !containerId))) return null;
  return { boardScope: identity[0] as string, containerId: containerId as string | null, itemId };
}

function recoveryEditorFields(mode: EditorMode, taskId: string | null, rowId: string | null, columnId: string | null) {
  if (mode === 'todo' && taskId) return { editorKind: 'todo', taskId };
  if (mode === 'table' && rowId && columnId) {
    return { editorKind: 'table', rowId, columnId };
  }
  return mode === 'note' ? {} : null;
}

function captureCommentComposition(editor: Editor, dom: HTMLElement, domText: string, onCompositionDraft: EditorLatest['onCompositionDraft']) {
  let content = editor.getJSON();
  try { content = ProseMirrorDOMParser.fromSchema(editor.schema).parse(dom).toJSON(); } catch { /* Keep the editor document if the live DOM cannot be parsed. */ }
  return onCompositionDraft?.({ content, domText }) === true;
}


export default function NoteRichEditor(props: NoteRichEditorProps) {
  const { data, content: suppliedContent, value, placeholder, mode: presentationMode, editable, measureHeight, focusOnMount, shouldFocusOnMount, takePendingText, focusPoint, itemPresentationKey, activeRecoveryScopeKey, recoveryTaskId, recoveryRowId, recoveryColumnId, recoverySourceData, searchQuery, searchMode, onChange, onCompositionDraft, onFinish, onEscape, onSubmit, onNavigateCell, onEmptyBackspace, emptyBackspaceBehavior, initialInput, onInitialInputConsumed, onEmptyEnter, onSplit, onIndent, onOutdent, onSetTitle, onAddTitle, onAssignTask, titleVisible, onSetDueDate, todoTaskClipboard, todoTaskCutPending, createTodoTaskCutReference, onTodoTaskCut, onTodoTaskCutFailure, calloutPickerRequest, onCalloutPickerRequestHandled, emptyTextStyle, onEmptyTextStyleChange } = resolveEditorProps(props);
  const recoveryPresentationKey = props.recoveryPresentationKey ?? itemPresentationKey;
  const mode = presentationMode === 'link-caption' ? 'note' : presentationMode;
  const { registerEditor, unregisterEditor, trackEditorFinish } = useNoteEditing();
  const editorDraftRecovery: { saveDraft?: (draft: {
    boardScope: string; containerId: string | null; itemId: string; baseContent: object;
    domText: string; sourceSignature: string; editorKind?: string; taskId?: string;
    rowId?: string; columnId?: string;
  }) => { key: string; raw: string | null } | null;
    discardDraft?: (key: string, raw: string | null) => boolean;
  } | null = useEditorDraftRecovery();
  const saveEditorDraft = editorDraftRecovery?.saveDraft;
  const discardEditorDraft = editorDraftRecovery?.discardDraft;
  const [hasValidationError, setHasValidationError] = useState(false);
  const [calloutPicker, setCalloutPicker] = useState<CalloutPickerState | null>(null);
  const calloutPickerRef = useRef<CalloutPickerState | null>(null);
  const initialCalloutRequestRef = useRef(calloutPickerRequest);
  const focusRequestHandledRef = useRef(false);
  const initialInputProgressRef = useRef<{ sessionId: number | null; sequence: number }>({ sessionId: null, sequence: 0 });
  const reportValidationError = useCallback((error: unknown) => {
    setHasValidationError(Boolean(error));
  }, []);
  const latest = useRef<EditorLatest>({ measureHeight, onChange, onCompositionDraft, onFinish, onEscape, onSubmit, onNavigateCell, onEmptyBackspace, onInitialInputConsumed, onEmptyEnter, onSplit, onIndent, onOutdent, onSetTitle, onAddTitle, onAssignTask, onSetDueDate, todoTaskClipboard, todoTaskCutPending, createTodoTaskCutReference, onTodoTaskCut, onTodoTaskCutFailure, onEmptyTextStyleChange, onCalloutPickerRequestHandled, editable });
  const sourceDataRef = useRef(data);
  useLayoutEffect(() => {
    latest.current = { measureHeight, onChange, onCompositionDraft, onFinish, onEscape, onSubmit, onNavigateCell, onEmptyBackspace, onInitialInputConsumed, onEmptyEnter, onSplit, onIndent, onOutdent, onSetTitle, onAddTitle, onAssignTask, onSetDueDate, todoTaskClipboard, todoTaskCutPending, createTodoTaskCutReference, onTodoTaskCut, onTodoTaskCutFailure, onEmptyTextStyleChange, onCalloutPickerRequestHandled, editable };
  }, [editable, measureHeight, onChange, onCompositionDraft, onFinish, onEscape, onSubmit, onNavigateCell, onEmptyBackspace, onInitialInputConsumed, onEmptyEnter, onSplit, onIndent, onOutdent, onSetTitle, onAddTitle, onAssignTask, onSetDueDate, todoTaskClipboard, todoTaskCutPending, createTodoTaskCutReference, onTodoTaskCut, onTodoTaskCutFailure, onEmptyTextStyleChange, onCalloutPickerRequestHandled]);
  useLayoutEffect(() => { sourceDataRef.current = recoverySourceData ?? data; }, [data, recoverySourceData]);
  const [initialContent] = useState(() => mode === 'table-title'
    ? createPlainTitleContent(value)
    : suppliedContent || getNoteContent(data) || { type: 'doc', content: [{ type: 'paragraph' }] });
  const documentJSONRef = useRef<{ document: Editor['state']['doc']; content: ReturnType<Editor['getJSON']> } | null>(null);
  const readDocumentJSON = useCallback((current: Editor) => {
    const document = current.state.doc;
    if (documentJSONRef.current?.document === document) return documentJSONRef.current.content;
    const content = current.getJSON();
    documentJSONRef.current = { document, content };
    return content;
  }, []);
  const measuredHeightRef = useRef<number | undefined>(undefined);
  const pendingContentRef = useRef<NoteNode | string | null>(null);
  const rejectedPasteRef = useRef(false);
  const lastEmittedContentRef = useRef<NoteNode>(typeof initialContent === 'string'
    ? createNoteContent(initialContent) : initialContent);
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

  const applyEmptyTextStyleSilently = useCallback((current: Editor, style: unknown) => {
    applyingEmptyTextStyleRef.current = true;
    try { applyEmptyTextStyle(current, style); }
    finally { applyingEmptyTextStyleRef.current = false; }
  }, [applyEmptyTextStyle]);

  const canReportEmptyTextStyle = useCallback((current: Editor, transaction?: Transaction) => {
    const view = getMountedEditorView(current);
    if (mode !== 'table' || !view || view.composing || current.state.doc.textContent.length > 0
        || applyingEmptyTextStyleRef.current) return false;
    if (transaction && !transaction.docChanged && !transaction.storedMarksSet) return false;
    return emptyTextStyleSeedRef.current.editor === current && emptyTextStyleSeedRef.current.ready;
  }, [mode]);

  const reportEmptyTextStyle = useCallback((current: Editor, transaction?: Transaction) => {
    if (!canReportEmptyTextStyle(current, transaction)) return;
    if (transaction?.docChanged && transaction.before?.textContent?.length > 0) {
      const prior = normalizeTableCellTextStyle(getTableCellTextStyle({ content: transaction.before.toJSON() }));
      if (JSON.stringify(readEmptyTextStyle(current)) !== JSON.stringify(prior)) applyEmptyTextStyleSilently(current, prior);
    }
    const style = readEmptyTextStyle(current);
    const signature = JSON.stringify(style);
    if (lastReportedEmptyTextStyleRef.current === signature) return;
    lastReportedEmptyTextStyleRef.current = signature;
    latest.current.onEmptyTextStyleChange?.(style);
  }, [applyEmptyTextStyleSilently, canReportEmptyTextStyle, readEmptyTextStyle]);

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

  const clipboardContext: ClipboardContext = { mode, latest, rejectedPasteRef, acceptTaskPaste, reportValidationError };

  const editor: Editor = useEditor({
    extensions: [...getBaseExtensions(mode), NoteContentGuard.configure({
      onValidationError: reportValidationError,
      validateContent: getContentValidator(mode)
    })],
    content: initialContent as Content,
    editable,
    immediatelyRender: mode === 'note',
    shouldRerenderOnTransaction: false,
    editorProps: {
      handleDOMEvents: {
        copy: (view, event) => writeTodoTaskSelection(view, event, latest.current.todoTaskClipboard)
          || copyMentionSelection(view, event, { canPreserveMention: MENTION_EDITOR_MODES.has(mode) }),
        cut: (view, event) => handleEditorCut(clipboardContext, view, event),
        paste: (view, event) => handleEditorPaste(clipboardContext, view, event),
        beforeinput: (_view, event) => blockWhileTaskCutPending(clipboardContext, event),
        compositionstart: (_view, event) => blockWhileTaskCutPending(clipboardContext, event),
        drop: (_view, event) => blockWhileTaskCutPending(clipboardContext, event)
      },
      transformPastedHTML: html => transformPastedEditorHTML(clipboardContext, html),
      transformPasted: mode === 'todo' ? (slice, view) => acceptTaskPaste(slice, view.state.schema) : undefined,
      clipboardTextParser: mode === 'table-title' || mode === 'todo'
        ? (text, _context, _plainText, view) => parseEditorClipboardText(clipboardContext, text, view)
        : undefined,
      handlePaste: () => {
        if (!rejectedPasteRef.current) return false;
        rejectedPasteRef.current = false;
        return true;
      },
      attributes: {
        class: 'note-rich-editor w-full outline-none select-text',
        'data-placeholder': placeholder || '',
        'aria-label': EDITOR_ARIA_LABELS[presentationMode] || 'Note text'
      },
      handleKeyDown: (view, event) => handleEditorKeyDown({
        editor, mode, editable, emptyBackspaceBehavior, latest, mentionKeyHandlerRef, finishEditorRef,
        stopEscapePropagation: presentationMode === 'link-caption'
      }, view, event)
    },
    onUpdate: ({ editor: current }: { editor: Editor }) => {
      const view = getMountedEditorView(current);
      if (!view || view.composing) return;
      const rawContent = readDocumentJSON(current);
      if (mode === 'table-title') {
        const text = currentEditorValue(current, mode, rawContent);
        if (text !== null) {
          lastEmittedContentRef.current = rawContent;
          latest.current.onChange?.(text);
        }
        return;
      }
      const nextContent = mode === 'todo' ? normalizeTaskEditorContent(rawContent) : rawContent;
      if (!nextContent) return;
      lastEmittedContentRef.current = rawContent;
      const height = latest.current.measureHeight ? getMeasuredEditorHeight(view.dom, mode) : undefined;
      measuredHeightRef.current = height;
      latest.current.onChange?.(nextContent, height);
    },
    onTransaction: ({ editor: current, transaction }: { editor: Editor; transaction: Transaction }) => {
      if ((mode === 'note' || mode === 'todo') && transaction.docChanged) {
        getEditorBoardLinkMetadataStore(current).setIds(collectBoardLinkIds(readDocumentJSON(current)));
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
    if (!editor || (mode !== 'note' && mode !== 'todo')) return;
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
      if (JSON.stringify(readEmptyTextStyle(editor)) !== JSON.stringify(target)) applyEmptyTextStyleSilently(editor, target);
    }
    emptyTextStyleSeedRef.current = { editor, ready: true };
    reportEmptyTextStyle(editor);
  }, [applyEmptyTextStyleSilently, editor, emptyTextStyle, mode, readEmptyTextStyle, reportEmptyTextStyle]);

  useLayoutEffect(() => {
    if (!editor || mode !== 'todo') return;
    const key = new PluginKey('todoTaskCutPendingGuard');
    const guard = new Plugin({
      key,
      filterTransaction: transaction => !latest.current.todoTaskCutPending
        || !transaction.docChanged || allowingTaskCutSyncRef.current
    });
    const mountGuard = () => {
      const view = getMountedEditorView(editor);
      if (view && !key.get(view.state)) editor.registerPlugin(guard);
    };
    mountGuard();
    editor.on('mount', mountGuard);
    return () => {
      editor.off('mount', mountGuard);
      if (getMountedEditorView(editor)) editor.unregisterPlugin(key);
    };
  }, [editor, mode]);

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
    const focusEditor = () => {
      const view = getMountedEditorView(editor);
      if (focusRequestHandledRef.current || !editable || !editor || !editor.isEditable || !view || view.composing) return;
      const activeElement = document.activeElement;
      const isCommentTrigger = activeElement instanceof Element
        && Boolean(activeElement.closest('[data-attached-comment-request], [data-comment-editor-focus-trigger]'));
      const isEditorFocused = activeElement === view.dom || view.dom.contains(activeElement);
      if (shouldFocusOnMount?.() === false || (activeElement !== document.body && activeElement !== document.documentElement
          && !isCommentTrigger && !isEditorFocused)) {
        focusRequestHandledRef.current = true;
        return;
      }
      focusRequestHandledRef.current = true;
      if (!isEditorFocused) {
        view.dispatch(view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)));
        view.focus();
      }
    };
    if (mode === 'comment') {
      // The canvas can move a comment card when it enters editing.
      const frame = requestAnimationFrame(focusEditor);
      return () => cancelAnimationFrame(frame);
    }
    focusEditor();
  }, [editable, editor, focusOnMount, mode, shouldFocusOnMount]);

  useLayoutEffect(() => {
    if (!editor || !recoveryPresentationKey) return undefined;
    const view = getMountedEditorView(editor);
    if (!view) return undefined;
    const tracksCommentDraft = () => typeof latest.current.onCompositionDraft === 'function';
    const identity = parseRecoveryIdentity(recoveryPresentationKey);
    const fields = recoveryEditorFields(presentationMode, recoveryTaskId, recoveryRowId, recoveryColumnId);
    if (mode !== 'comment' && (!identity || !fields || !saveEditorDraft || emptyBackspaceBehavior === 'native-caption')) return undefined;

    let composing = view.composing;
    let exitDraft: { key: string; raw: string | null; domText: string } | null = null;
    let pageHidden = false;
    const startComposition = () => { composing = true; };
    const endComposition = () => { composing = false; };
    const { dom } = view;
    const readDomText = () => typeof dom.innerText === 'string' ? dom.innerText : dom.textContent || '';
    const captureComposition = () => {
      if (!composing) return false;
      const domText = readDomText();
      if (mode === 'comment') return captureCommentComposition(editor, dom, domText, latest.current.onCompositionDraft);
      if (!identity || !fields || !saveEditorDraft) return false;
      const baseContent = lastEmittedContentRef.current;
      try {
        const baseline = editor.schema.nodeFromJSON(baseContent);
        const live = ProseMirrorDOMParser.fromSchema(editor.schema).parse(dom);
        if (live.textBetween(0, live.content.size, '\n') === baseline.textBetween(0, baseline.content.size, '\n')) return false;
      } catch { /* Preserve the live text if it cannot be compared. */ }
      const draft = saveEditorDraft({
        ...identity, ...fields, baseContent, domText,
        sourceSignature: JSON.stringify(sourceDataRef.current || null)
      });
      if (draft) exitDraft = { ...draft, domText };
      return draft?.raw != null;
    };
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!composing || (mode === 'comment' && (!tracksCommentDraft() || captureComposition()))) return;
      // The user can cancel this navigation and continue composing. Save on pagehide.
      event.preventDefault();
      event.returnValue = '';
    };
    const pageHide = () => {
      if (pageHidden) return;
      pageHidden = true;
      captureComposition();
    };
    const pageShow = () => {
      if (!pageHidden) return;
      pageHidden = false;
      if (exitDraft && dom.isConnected && readDomText() === exitDraft.domText) {
        discardEditorDraft?.(exitDraft.key, exitDraft.raw);
      }
      exitDraft = null;
    };
    view.dom.addEventListener('compositionstart', startComposition);
    view.dom.addEventListener('compositionend', endComposition);
    window.addEventListener('beforeunload', beforeUnload);
    window.addEventListener('pagehide', pageHide);
    window.addEventListener('pageshow', pageShow);
    return () => {
      if (!pageHidden) captureComposition();
      view.dom.removeEventListener('compositionstart', startComposition);
      view.dom.removeEventListener('compositionend', endComposition);
      window.removeEventListener('beforeunload', beforeUnload);
      window.removeEventListener('pagehide', pageHide);
      window.removeEventListener('pageshow', pageShow);
    };
  }, [editor, recoveryPresentationKey, mode, presentationMode, recoveryTaskId, recoveryRowId, recoveryColumnId, emptyBackspaceBehavior, saveEditorDraft, discardEditorDraft]);

  const canSetTaskDueDate = mode === 'todo' && Boolean(onSetDueDate);
  const canAssignTask = mode === 'todo' && Boolean(onAssignTask);
  const canIndentTask = mode === 'todo' && Boolean(onIndent);
  const canOutdentTask = mode === 'todo' && Boolean(onOutdent);
  useEffect(() => {
    if (!editor) return undefined;
    registerEditor(editor, {
      mode: presentationMode,
      itemPresentationKey,
      activeRecoveryScopeKey: mode === 'comment' ? activeRecoveryScopeKey : null,
      onSetTitle: mode === 'todo' ? () => latest.current.onSetTitle?.() : null,
      titleVisible: mode === 'todo' && titleVisible,
      onFinish: () => finishEditorRef.current?.(),
      onSetDueDate: canSetTaskDueDate ? (anchor?: HTMLElement) => latest.current.onSetDueDate?.(anchor) : null,
      onAssignTask: canAssignTask ? () => latest.current.onAssignTask?.() : null,
      onIndentTask: canIndentTask ? () => latest.current.onIndent?.() : null,
      onOutdentTask: canOutdentTask ? () => latest.current.onOutdent?.() : null
    });
    return () => { unregisterEditor(editor); };
  }, [activeRecoveryScopeKey, editor, itemPresentationKey, mode, canAssignTask, canIndentTask, canOutdentTask, canSetTaskDueDate, presentationMode, registerEditor, titleVisible, unregisterEditor]);

  useLayoutEffect(() => {
    const view = getMountedEditorView(editor);
    if (!editor || mode !== 'note' || !view?.dom?.isConnected) return undefined;
    const requestedOrdinal = initialCalloutRequestRef.current;
    if (typeof requestedOrdinal !== 'number' || !Number.isInteger(requestedOrdinal)) return undefined;
    let active = true;
    queueMicrotask(() => {
      if (!active || !view.dom.isConnected) return;
      initialCalloutRequestRef.current = null;
      if (!shouldFocusOnMount || shouldFocusOnMount()) {
        const position = findCalloutPosition(editor, requestedOrdinal);
        const nodeDOM = position !== null ? view.nodeDOM(position) : null;
        const anchor = nodeDOM instanceof Element ? nodeDOM.querySelector('.note-callout-icon') : null;
        if (position !== null && anchor instanceof HTMLElement) openCalloutPickerAt(position, anchor);
      }
      latest.current.onCalloutPickerRequestHandled?.();
    });
    return () => { active = false; };
  }, [editor, mode, openCalloutPickerAt, shouldFocusOnMount]);

  useEffect(() => {
    const view = getMountedEditorView(editor);
    if (!editor || mode === 'note' || mode === 'comment' || (mode === 'table' && takePendingText)
        || !latest.current.editable || !editor.isEditable || !view || view.composing) return undefined;
    editor.commands.focus('end');
    return undefined;
  }, [editor, mode, takePendingText]);

  useEffect(() => {
    if (!editor || (mode !== 'note' && !(mode === 'table' && takePendingText)) || !editable) return;
    let effectActive = true;
    let queued = false;
    let finished = false;
    const focusMountedNote = () => {
      queued = false;
      if (!effectActive || finished) return;
      const view = getMountedEditorView(editor);
      if (!view?.dom.isConnected || view.composing || !editor.isEditable) return;
      const doc = view.dom.ownerDocument;
      const active = doc.activeElement;
      const alreadyFocused = view.dom.contains(active);
      const allowed = shouldFocusOnMount ? shouldFocusOnMount() : !active || active === doc.body || active === doc.documentElement;
      finished = true;
      if (!alreadyFocused && allowed) {
        const hit = focusPoint && doc.elementFromPoint(focusPoint.left, focusPoint.top);
        const point = hit && view.dom.contains(hit) ? view.posAtCoords(focusPoint) : null;
        const selection = point
          ? TextSelection.near(view.state.doc.resolve(point.pos))
          : TextSelection.atEnd(view.state.doc);
        const transaction = view.state.tr.setSelection(selection);
        if (mode === 'table') transaction.setStoredMarks(view.state.storedMarks);
        view.dispatch(transaction);
        view.focus();
      }
      const text = takePendingText?.();
      if (text && allowed && view.hasFocus() && !view.composing) {
        view.dispatch(view.state.tr.insertText(text).scrollIntoView());
      }
    };
    const requestFocus = () => {
      if (!effectActive || queued || finished) return;
      queued = true;
      queueMicrotask(focusMountedNote);
    };
    requestFocus();
    editor.on('create', requestFocus);
    editor.on('mount', requestFocus);
    return () => {
      effectActive = false;
      editor.off('create', requestFocus);
      editor.off('mount', requestFocus);
    };
  }, [editable, editor, focusPoint, mode, shouldFocusOnMount, takePendingText]);

  useEffect(() => {
    if (!editor || (mode !== 'table-title' && !data)) return;
    const nextContent = mode === 'table-title'
      ? createPlainTitleContent(value)
      : suppliedContent || getNoteContent(data);
    const rawContent = readDocumentJSON(editor);
    const currentContent = mode === 'table-title'
      ? createPlainTitleContent(currentEditorValue(editor, mode, rawContent) || '')
      : mode === 'todo' ? normalizeTaskEditorContent(rawContent) : rawContent;
    if (nextContent && !equalJSON(currentContent, nextContent)) {
      if (equalJSON(nextContent, lastEmittedContentRef.current)) return;
      if (getMountedEditorView(editor)?.composing) pendingContentRef.current = nextContent;
      else {
        allowingTaskCutSyncRef.current = true;
        try { editor.commands.setContent(nextContent as Content, { emitUpdate: false }); }
        finally { allowingTaskCutSyncRef.current = false; }
        if (mode === 'note' || mode === 'todo') {
          getEditorBoardLinkMetadataStore(editor).setIds(collectBoardLinkIds(nextContent));
        }
        lastEmittedContentRef.current = typeof nextContent === 'string' ? readDocumentJSON(editor) : nextContent;
      }
    } else pendingContentRef.current = null;
  }, [data, editor, mode, readDocumentJSON, suppliedContent, value]);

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
      if (!currentView || !element?.isConnected || currentView.composing) return;
      const height = getMeasuredEditorHeight(element, mode);
      if (height === measuredHeightRef.current) return;
      measuredHeightRef.current = height;
      latest.current.onChange?.(readDocumentJSON(editor), height, 'measure');
    };
    let frame = measureHeight ? requestAnimationFrame(measure) : 0;
    const observer = measureHeight ? new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    }) : null;
    observer?.observe(view.dom);
    const finishComposition = () => {
      const currentView = getMountedEditorView(editor);
      if (!currentView?.dom?.isConnected) return;
      reportEmptyTextStyle(editor);
      const pending = pendingContentRef.current;
      pendingContentRef.current = null;
      if (pending && !equalJSON(pending, lastEmittedContentRef.current) && !equalJSON(readDocumentJSON(editor), pending)) {
        editor.commands.setContent(pending as Content, { emitUpdate: false });
        lastEmittedContentRef.current = typeof pending === 'string' ? readDocumentJSON(editor) : pending;
      } else {
        const previous = editor.schema.nodeFromJSON(lastEmittedContentRef.current);
        if (previous.eq(currentView.state.doc)) return;
        const rawContent = readDocumentJSON(editor);
        const content = mode === 'table-title'
          ? currentEditorValue(editor, mode, rawContent)
          : mode === 'todo' ? normalizeTaskEditorContent(rawContent) : rawContent;
        if (!content) return;
        lastEmittedContentRef.current = rawContent;
        const height = latest.current.measureHeight ? getMeasuredEditorHeight(currentView.dom, mode) : undefined;
        measuredHeightRef.current = height;
        latest.current.onChange?.(content, height, 'document');
      }
    };
    view.dom.addEventListener('compositionend', finishComposition);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      view.dom.removeEventListener('compositionend', finishComposition);
    };
  }, [editor, measureHeight, mode, readDocumentJSON, reportEmptyTextStyle]);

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
