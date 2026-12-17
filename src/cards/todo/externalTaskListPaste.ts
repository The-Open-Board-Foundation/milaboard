import { createId } from '../../shared/id';
import { MAX_ITEM_DATA_BYTES } from '../../shared/domain/limits';
import { getNoteText, validateNoteContent } from '../../shared/domain/noteContent';
import { MAX_TODO_ASSIGNEES, validateTodoTasks } from '../../shared/domain/todoContent';
import { isValidTaskDue, isValidTaskDueReminder } from '../../shared/domain/taskDueDate';
import { parsePastedNoteHTML } from '../../frontend/features/notes/noteEditorSchema';

const TASK_LIST_MARKER = 'data-type="taskList"';
const TASK_LIST_TITLE_SELECTOR = 'h2[data-type="task-list-title"]';
const TASK_ITEM_ID_SELECTOR = 'ul[data-type="taskList"] li[data-type="taskItem"][data-task-id]';
const OPTIONAL_TASK_BOOLEAN_ATTRIBUTES = ['data-mn-task-show-due-date', 'data-mn-task-show-assignments'];
const TASK_COPY_ID_PATTERN = /^[0-9A-Za-z_-]{1,128}$/;
const byteLength = (value: any) => new TextEncoder().encode(value).byteLength;
const containsHeading = (node: any) => node?.type === 'heading' || node?.content?.some(containsHeading);

function taskBooleanAttribute(taskItem: any, name: any) {
  if (!taskItem?.hasAttribute(name)) return undefined;
  const value = taskItem.getAttribute(name);
  if (value === 'true') return true;
  if (value === 'false') return false;
  return undefined;
}

function cleanTrailingWhitespaceNodes(body: any) {
  const children = [...body.childNodes].reverse();
  for (let index = 0; index < children.length - 1; index += 1) {
    const node = children[index];
    const isWhitespaceOnly = node.nodeType !== Node.TEXT_NODE && node.nodeType !== Node.ELEMENT_NODE
      || !node.textContent?.trim();
    if (!isWhitespaceOnly) break;
    body.removeChild(node);
  }
}

function taskContentFromParagraph(paragraph: any) {
  if (paragraph?.type !== 'paragraph' || (paragraph.content !== undefined && !Array.isArray(paragraph.content))) return null;
  const content = {
    type: 'doc',
    content: [{ type: 'paragraph', ...(paragraph.content?.length ? { content: paragraph.content } : {}) }]
  };
  return validateNoteContent(content) ? null : content;
}

function taskReminderFromHtml(sourceDue: any) {
  const reminderTimestamp = sourceDue.reminderTimestamp;
  const validReminderTimestamp = reminderTimestamp === null
    || (Number.isSafeInteger(reminderTimestamp) && Number.isFinite(new Date(reminderTimestamp).getTime()));
  if (validReminderTimestamp) {
    const reminder = {
      type: sourceDue.reminder,
      at: reminderTimestamp === null ? null : new Date(reminderTimestamp).toISOString()
    };
    if (isValidTaskDueReminder(reminder)) return reminder;
  }
  return null;
}

function sourceDueFromHtml(taskItem: any) {
  const encoded = taskItem?.getAttribute('data-mn-task-due-date');
  if (!encoded) return null;
  let sourceDue;
  try { sourceDue = JSON.parse(encoded); } catch { return null; }
  if (!sourceDue || typeof sourceDue !== 'object' || Array.isArray(sourceDue)
    || !Number.isSafeInteger(sourceDue.timestamp) || typeof sourceDue.hasTime !== 'boolean') return null;
  return sourceDue;
}

function taskDueFromHtml(taskItem: any) {
  const sourceDue = sourceDueFromHtml(taskItem);
  if (!sourceDue) return null;
  const date = new Date(sourceDue.timestamp);
  if (!Number.isFinite(date.getTime())) return null;
  
  let due: { date?: string, at?: string, reminder?: { type: string, at: string | null } };
  if (sourceDue.hasTime) {
    try { due = { at: date.toISOString() }; } catch { return null; }
  } else {
    // The source carries a local Date timestamp but no source timezone. Use the
    // receiver's local calendar date to match how the pasted timestamp displays here.
    const year = date.getFullYear();
    if (year < 1 || year > 9999) return null;
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    due = { date: `${String(year).padStart(4, '0')}-${month}-${day}` };
  }
  const reminder = taskReminderFromHtml(sourceDue);
  if (reminder) due.reminder = reminder;
  return isValidTaskDue(due) ? due : null;
}

function directTaskItems(listElement: any) {
  if (!listElement || [...listElement.children].some(child => !child.matches('li[data-type="taskItem"]'))) return null;
  return [...listElement.children];
}

function taskItemTextMatches(sourceTaskItem: any, paragraph: any) {
  const sourceCopy = sourceTaskItem?.cloneNode(true);
  if (!sourceCopy) return false;
  sourceCopy.querySelectorAll('ul[data-type="taskList"]').forEach((list: any) => list.remove());
  const sourceText = (sourceCopy.textContent || '').replace(/\u00a0/g, ' ').trim();
  const parsedText = getNoteText({ content: { type: 'doc', content: [paragraph] } }).replace(/\u00a0/g, ' ').trim();
  return sourceText === parsedText;
}

function appendTaskRow(tasks: any[], taskItem: any, sourceTaskItem: any, nestedLists: any[], paragraphs: any[], content: any, depth: number) {
  const sourceNestedLists = sourceTaskItem
    ? [...sourceTaskItem.children].filter(child => child.matches('ul[data-type="taskList"]')) : [];
  const rowAligned = sourceTaskItem && nestedLists.length === sourceNestedLists.length
    && taskItemTextMatches(sourceTaskItem, paragraphs[0]);
  const due = rowAligned ? taskDueFromHtml(sourceTaskItem) : null;
  const showDueDate = rowAligned ? taskBooleanAttribute(sourceTaskItem, OPTIONAL_TASK_BOOLEAN_ATTRIBUTES[0]) : undefined;
  const showAssignments = rowAligned ? taskBooleanAttribute(sourceTaskItem, OPTIONAL_TASK_BOOLEAN_ATTRIBUTES[1]) : undefined;
  tasks.push({ id: createId(), content, completed: taskItem.attrs?.checked === true, depth,
    ...(due ? { due } : {}),
    ...(showDueDate !== undefined ? { showDueDate } : {}),
    ...(showAssignments !== undefined ? { showAssignments } : {}) });
  return rowAligned ? sourceNestedLists[0] : null;
}

function taskItemParts(taskItem: any) {
  if (taskItem?.type !== 'taskItem' || !Array.isArray(taskItem.content)) return null;
  const paragraphs = taskItem.content.filter((node: any) => node?.type === 'paragraph');
  const nestedLists = taskItem.content.filter((node: any) => node?.type === 'taskList');
  if (paragraphs.length !== 1 || paragraphs[0] !== taskItem.content[0]
    || nestedLists.length > 1 || taskItem.content.some((node: any) => node !== paragraphs[0] && node?.type !== 'taskList')) return null;
  return { paragraphs, nestedLists };
}

function appendTaskList(taskList: any, sourceList: any, depth: any, tasks: any) {
  if (taskList?.type !== 'taskList' || !Array.isArray(taskList.content)) return false;
  const sourceItems: any = directTaskItems(sourceList);
  const sourceListAligned = sourceItems?.length === taskList.content.length;
  for (let itemIndex = 0; itemIndex < taskList.content.length; itemIndex += 1) {
    const taskItem = taskList.content[itemIndex];
    const parts = taskItemParts(taskItem);
    if (!parts) return false;
    const { paragraphs, nestedLists } = parts;
    const content = taskContentFromParagraph(paragraphs[0]);
    if (!content) return false;
    const sourceTaskItem = sourceListAligned ? sourceItems[itemIndex] : null;
    const nestedSource = appendTaskRow(tasks, taskItem, sourceTaskItem, nestedLists, paragraphs, content, depth);
    if (nestedLists.length && !appendTaskList(nestedLists[0], nestedSource, depth + 1, tasks)) return false;
  }
  return true;
}

function normalizeTaskListHeading(parsedHtml: Document) {
  const leadingHeading = parsedHtml.body.firstElementChild;
  if (leadingHeading && /^H[3-6]$/.test(leadingHeading.tagName)) {
    const normalizedHeading = parsedHtml.createElement('h2');
    while (leadingHeading.firstChild) normalizedHeading.append(leadingHeading.firstChild);
    leadingHeading.replaceWith(normalizedHeading);
  }
}

function readTaskListRows(nodes: any[], leadingParagraph: any, body: HTMLElement) {
  const tasks: any[] = [];
  if (leadingParagraph) {
    const content = taskContentFromParagraph(leadingParagraph);
    if (!content) return null;
    tasks.push({ id: createId(), content, completed: false, depth: 0 });
  }
  const sourceTaskLists = [...body.children].filter(element => element.matches('ul[data-type="taskList"]'));
  const sourceListsAligned = sourceTaskLists.length === nodes.length;
  for (let index = 0; index < nodes.length; index += 1) {
    const sourceList = sourceListsAligned ? sourceTaskLists[index] : null;
    if (!appendTaskList(nodes[index], sourceList, 0, tasks)) return null;
  }

  return tasks;
}

function readTaskListHtml(html: any) {
  if (typeof html !== 'string' || !html || byteLength(html) > MAX_ITEM_DATA_BYTES
    || typeof DOMParser === 'undefined') return null;
  const parsedHtml = new DOMParser().parseFromString(html, 'text/html');
  cleanTrailingWhitespaceNodes(parsedHtml.body);
  normalizeTaskListHeading(parsedHtml);
  return parsedHtml;
}

function hasTaskListProvenance(body: HTMLElement) {
  const explicitTitle = body.firstElementChild?.matches(TASK_LIST_TITLE_SELECTOR) === true;
  return explicitTitle || [...body.querySelectorAll(TASK_ITEM_ID_SELECTOR)]
    .some(taskItem => Boolean(taskItem.getAttribute('data-task-id')));
}

function parsedTaskListNodes(normalizedHtml: string) {
  const parsed = parsePastedNoteHTML(normalizedHtml);
  if (!parsed || validateNoteContent(parsed) || !Array.isArray(parsed.content) || !parsed.content.length) return null;
  return [...parsed.content];
}

/** Read a proven task-list clipboard payload. Return null for ordinary rich-text paste. */
export function parseExternalHtmlTaskList(html: any) {
  const parsedHtml = readTaskListHtml(html);
  if (!parsedHtml) return null;
  const normalizedHtml = parsedHtml.body.innerHTML;
  if (!normalizedHtml.includes(TASK_LIST_MARKER)) return null;
  const proven = hasTaskListProvenance(parsedHtml.body);
  const nodes = parsedTaskListNodes(normalizedHtml);
  if (!nodes) return null;

  const first = nodes[0];
  const hasTitle = first?.type === 'heading';
  if (hasTitle) nodes.shift();
  const title = hasTitle ? getNoteText({ content: { type: 'doc', content: [first] } }).trim() : '';
  const leadingParagraph = nodes[0]?.type === 'paragraph' ? nodes.shift() : null;
  if (!nodes.length || nodes.some(node => node?.type !== 'taskList' || containsHeading(node))) return null;

  const tasks = readTaskListRows(nodes, leadingParagraph, parsedHtml.body);
  if (!tasks || !proven || validateTodoTasks(tasks)) return null;
  const result = { tasks, title, showTitle: hasTitle, titlePromptDismissed: hasTitle };
  return byteLength(JSON.stringify(result)) <= MAX_ITEM_DATA_BYTES ? result : null;
}

function validCopiedAssignments(source: any) {
  return !(!Array.isArray(source.expectedAssigneeIds) || !source.expectedAssigneeIds.length
      || source.expectedAssigneeIds.length > MAX_TODO_ASSIGNEES
      || source.expectedAssigneeIds.some((id: any) => !TASK_COPY_ID_PATTERN.test(id || ''))
      || new Set<any>(source.expectedAssigneeIds).size !== source.expectedAssigneeIds.length
      || typeof source.expectedShowAssignmentsPresent !== 'boolean'
      || (source.expectedShowAssignmentsPresent
        ? typeof source.expectedShowAssignments !== 'boolean'
        : source.expectedShowAssignments !== undefined));
}

const TASK_COPY_SOURCE_KEYS = ['version', 'sourceBoardId', 'sourceNamespace', 'sourceOwnerUserId',
  'sourceContainerId', 'sourceItemId', 'sourceTaskId', 'expectedAssigneeIds',
  'expectedShowAssignmentsPresent', 'expectedShowAssignments', 'expectedTaskContent', 'expectedCompleted'];
const TASK_CUT_SOURCE_KEYS = ['version', 'sourceBoardId', 'sourceMutationId', 'sourceNamespace',
  'sourceOwnerUserId', 'sourceContainerId', 'sourceItemId', 'sourceTaskId', 'expectedTaskContent',
  'expectedCompleted'];
const TASK_CUT_MUTATION_ID_PATTERN = /^[0-9A-Za-z_-]{1,32}:[0-9a-fA-F-]{36}$/;

const validTaskCopyId = (value: any) => TASK_COPY_ID_PATTERN.test(value || '');

function validTaskSourceShape(source: any, allowedKeys: string[]) {
  return Boolean(source) && typeof source === 'object' && !Array.isArray(source)
    && !Object.keys(source).some(key => !allowedKeys.includes(key))
    && source.version === 1;
}

function validTaskSourceLocation(source: any) {
  return validTaskCopyId(source.sourceBoardId)
    && ['owner', 'shared'].includes(source.sourceNamespace)
    && validTaskCopyId(source.sourceOwnerUserId)
    && (source.sourceContainerId === null || validTaskCopyId(source.sourceContainerId))
    && validTaskCopyId(source.sourceItemId)
    && validTaskCopyId(source.sourceTaskId);
}

function validTaskSourceExpectation(source: any) {
  return Boolean(source.expectedTaskContent) && !validateNoteContent(source.expectedTaskContent)
    && typeof source.expectedCompleted === 'boolean';
}

function validTaskCopySource(source: any) {
  return validTaskSourceShape(source, TASK_COPY_SOURCE_KEYS)
    && validTaskSourceLocation(source)
    && validCopiedAssignments(source)
    && validTaskSourceExpectation(source);
}

function validTaskCutSource(source: any) {
  return validTaskSourceShape(source, TASK_CUT_SOURCE_KEYS)
    && typeof source.sourceMutationId === 'string' && TASK_CUT_MUTATION_ID_PATTERN.test(source.sourceMutationId)
    && validTaskSourceLocation(source)
    && validTaskSourceExpectation(source);
}

function validInternalTaskPasteInput(html: any, payload: any, parsedTaskList: any) {
  return typeof html === 'string' && typeof payload === 'string' && byteLength(payload) <= MAX_ITEM_DATA_BYTES
    && Boolean(parsedTaskList) && parsedTaskList.tasks?.length === 1 && typeof DOMParser !== 'undefined';
}

function parseTaskSourcePayload(payload: string) {
  try { return JSON.parse(payload); } catch { return null; }
}

function internalTaskRowMatches(html: string, source: any, parsedTaskList: any) {
  const htmlDocument = new DOMParser().parseFromString(html, 'text/html');
  const rows = [...htmlDocument.querySelectorAll('ul[data-type="taskList"] li[data-type="taskItem"][data-task-id]')];
  if (rows.length !== 1 || rows[0].getAttribute('data-task-id') !== source.sourceTaskId
      || rows[0].querySelector('ul[data-type="taskList"]')) return false;
  const task = parsedTaskList.tasks[0];
  return task.completed === source.expectedCompleted
    && JSON.stringify(task.content) === JSON.stringify(source.expectedTaskContent);
}

function readInternalTaskSource(html: any, payload: any, parsedTaskList: any, validSource: (source: any) => boolean) {
  if (!validInternalTaskPasteInput(html, payload, parsedTaskList)) return null;
  const source = parseTaskSourcePayload(payload);
  if (!validSource(source)) return null;
  return internalTaskRowMatches(html, source, parsedTaskList) ? source : null;
}

/** Read private row-copy provenance only when it still matches its exact HTML task row. */
export function parseInternalTodoTaskCopy(html: any, payload: any, parsedTaskList: any) {
  const source = readInternalTaskSource(html, payload, parsedTaskList, validTaskCopySource);
  if (!source) return null;
  return {
    sourceBoardId: source.sourceBoardId,
    sourceNamespace: source.sourceNamespace,
    sourceOwnerUserId: source.sourceOwnerUserId,
    sourceContainerId: source.sourceContainerId,
    sourceItemId: source.sourceItemId,
    sourceTaskId: source.sourceTaskId,
    expectedAssigneeIds: source.expectedAssigneeIds,
    expectedShowAssignmentsPresent: source.expectedShowAssignmentsPresent,
    ...(source.expectedShowAssignmentsPresent ? { expectedShowAssignments: source.expectedShowAssignments } : {}),
    expectedContent: source.expectedTaskContent,
    expectedCompleted: source.expectedCompleted
  };
}

/** Read an actor-scoped cut reference when it matches the exact copied row. */
export function parseInternalTodoTaskCut(html: any, payload: any, parsedTaskList: any) {
  const source = readInternalTaskSource(html, payload, parsedTaskList, validTaskCutSource);
  if (!source) return null;
  return {
    sourceBoardId: source.sourceBoardId,
    sourceMutationId: source.sourceMutationId,
    sourceNamespace: source.sourceNamespace,
    sourceOwnerUserId: source.sourceOwnerUserId,
    sourceContainerId: source.sourceContainerId,
    sourceItemId: source.sourceItemId,
    sourceTaskId: source.sourceTaskId,
    expectedContent: source.expectedTaskContent,
    expectedCompleted: source.expectedCompleted
  };
}
