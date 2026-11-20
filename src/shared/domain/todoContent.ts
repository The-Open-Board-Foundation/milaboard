import { MAX_ITEM_DATA_BYTES } from './limits';
import { isPlainTextNoteWithinLimits, validateNoteContent } from './noteContent';
import { isValidTaskDue } from './taskDueDate';

const TASK_ID_PATTERN = /^[0-9A-Za-z_-]{1,128}$/;
export const MAX_TODO_ASSIGNEES = 20;
const isObject = (value: any) => value !== null && typeof value === 'object' && !Array.isArray(value);
const keysOnly = (value: any, allowed: any) => Object.keys(value).every(key => allowed.includes(key));

export const validateTodoContent = (content: any) => {
  if (validateNoteContent(content)) return 'To-do task content is invalid.';
  if (!Array.isArray(content.content) || content.content.length !== 1) return 'To-do task content must contain one paragraph.';
  const [paragraph] = content.content;
  if (!isObject(paragraph) || paragraph.type !== 'paragraph'
      || !keysOnly(paragraph, ['type', 'content'])
      || (paragraph.content !== undefined && !Array.isArray(paragraph.content))) {
    return 'To-do task content must contain one plain paragraph.';
  }
  return null;
};

export const createTodoContent = (text = '') => {
  const value = typeof text === 'string' ? text.replace(/\r\n?/g, '\n') : '';
  const content: any[] = [];
  const lines = value.split('\n');
  lines.forEach((line, index) => {
    if (line) content.push({ type: 'text', text: line });
    if (index < lines.length - 1) content.push({ type: 'hardBreak' });
  });
  return {
    type: 'doc',
    content: [{ type: 'paragraph', ...(content.length ? { content } : {}) }]
  };
};


export interface TaskReminder {
  type: string;
  at: string | null;
}

/** A due date with a day, or a due time with an instant. */
export interface TaskDue {
  date?: string;
  at?: string;
  reminder?: TaskReminder;
}

/** A node in a task's rich text document. */
export interface TodoContentNode {
  type?: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
  content?: readonly TodoContentNode[];
}

export interface TodoTask {
  id: string;
  content: TodoContentNode;
  completed: boolean;
  depth: number;
  due?: TaskDue;
  assigneeIds?: string[];
  showAssignments?: boolean;
  showDueDate?: boolean;
}

export const createTodoTask = ({ id, text = '', completed = false, depth = 0 }: {id: string, text?: string, completed?: boolean, depth?: number}): TodoTask => ({
  id,
  content: createTodoContent(text),
  completed,
  depth
});

/** Missing assignment visibility follows the native empty-task default. */
export const getTodoTaskShowAssignments = (task: Partial<TodoTask> | null | undefined) => task?.showAssignments === undefined
  ? (Array.isArray(task?.assigneeIds) && task.assigneeIds.length > 0)
  : task.showAssignments === true;

/** Missing due-date visibility follows the existing due value. */
export const getTodoTaskShowDueDate = (task: Partial<TodoTask> | null | undefined) => task?.showDueDate === undefined
  ? Boolean(task?.due)
  : task.showDueDate === true;

export const getTodoTaskContent = (task: any) => (
  isObject(task) && !validateTodoContent(task.content) ? task.content : null
);

export const getTodoTaskText = (task: any) => {
  const content = getTodoTaskContent(task);
  if (content) {
    const inline = content.content[0].content || [];
    return inline.map((node: any) => node.type === 'text' ? node.text
      : node.type === 'mention' ? `@${node.attrs?.label || ''}`
        : '\n').join('');
  }
  return isObject(task) && !Object.hasOwn(task, 'content') && typeof task.text === 'string' ? task.text : '';
};

export const validateTodoTasks = (tasks: any) => {
  if (!Array.isArray(tasks)) return 'To-do tasks must be an array.';
  const taskIds = new Set<any>();
  let previousDepth = -1;
  for (const task of tasks) {
    if (!isObject(task) || !keysOnly(task, ['id', 'content', 'completed', 'depth', 'due', 'assigneeIds', 'showAssignments', 'showDueDate'])
        || typeof task.id !== 'string' || !TASK_ID_PATTERN.test(task.id)) {
      return 'Every to-do task must have a valid id and canonical fields.';
    }
    if (taskIds.has(task.id)) return `Duplicate to-do task id: ${task.id}.`;
    taskIds.add(task.id);
    if (typeof task.completed !== 'boolean') return `To-do task ${task.id} has invalid completion state.`;
    if (!Number.isSafeInteger(task.depth) || task.depth < 0 || task.depth > previousDepth + 1) {
      return `To-do task ${task.id} has invalid indentation depth.`;
    }
    const contentError = validateTodoContent(task.content);
    if (contentError) return `To-do task ${task.id} has invalid content.`;
    if (Object.hasOwn(task, 'due') && !isValidTaskDue(task.due)) return `To-do task ${task.id} has an invalid due date.`;
    if (task.showAssignments !== undefined && typeof task.showAssignments !== 'boolean') {
      return `To-do task ${task.id} has invalid assignment visibility.`;
    }
    if (task.showDueDate !== undefined && typeof task.showDueDate !== 'boolean') {
      return `To-do task ${task.id} has invalid due-date visibility.`;
    }
    if (task.assigneeIds !== undefined && (!Array.isArray(task.assigneeIds)
        || task.assigneeIds.length > MAX_TODO_ASSIGNEES
        || task.assigneeIds.some((id: any) => typeof id !== 'string' || !TASK_ID_PATTERN.test(id))
        || new Set<any>(task.assigneeIds).size !== task.assigneeIds.length)) {
      return `To-do task ${task.id} has invalid assignees.`;
    }
    previousDepth = task.depth;
  }
  return null;
};

/** Convert authoring input into the one persisted task representation. */
export const normalizeTodoTasks = (tasks: unknown): TodoTask[] | null => {
  if (!Array.isArray(tasks)) return null;
  const normalized: TodoTask[] = [];
  let tasksBytes = 2;
  for (const task of tasks) {
    if (!isObject(task) || !keysOnly(task, ['id', 'text', 'content', 'completed', 'depth', 'due', 'assigneeIds', 'showAssignments', 'showDueDate'])
        || Object.hasOwn(task, 'text') === Object.hasOwn(task, 'content')) return null;
    if (Object.hasOwn(task, 'text') && !isPlainTextNoteWithinLimits(task.text)) return null;
    if (Object.hasOwn(task, 'due') && !isValidTaskDue(task.due)) return null;
    if (task.showAssignments !== undefined && typeof task.showAssignments !== 'boolean') return null;
    if (task.showDueDate !== undefined && typeof task.showDueDate !== 'boolean') return null;
    if (task.assigneeIds !== undefined && (!Array.isArray(task.assigneeIds)
        || task.assigneeIds.length > MAX_TODO_ASSIGNEES
        || task.assigneeIds.some((id: any) => typeof id !== 'string' || !TASK_ID_PATTERN.test(id))
        || new Set<any>(task.assigneeIds).size !== task.assigneeIds.length)) return null;
    const normalizedTask = {
      id: task.id,
      content: Object.hasOwn(task, 'text') ? createTodoContent(task.text) : task.content,
      completed: task.completed,
      depth: task.depth === undefined ? 0 : task.depth,
      ...(Object.hasOwn(task, 'due') ? {
        due: {
          ...(Object.hasOwn(task.due, 'date') ? { date: task.due.date } : { at: task.due.at }),
          ...(Object.hasOwn(task.due, 'reminder') ? { reminder: { ...task.due.reminder } } : {})
        }
      } : {}),
      ...(Object.hasOwn(task, 'assigneeIds') && task.assigneeIds.length ? { assigneeIds: [...task.assigneeIds] } : {}),
      ...(Object.hasOwn(task, 'showAssignments') ? { showAssignments: task.showAssignments } : {}),
      ...(Object.hasOwn(task, 'showDueDate') ? { showDueDate: task.showDueDate } : {})
    };
    if (validateTodoContent(normalizedTask.content)) return null;
    let taskBytes;
    try { taskBytes = new TextEncoder().encode(JSON.stringify(normalizedTask)).byteLength; }
    catch { return null; }
    tasksBytes += taskBytes + (normalized.length ? 1 : 0);
    if (tasksBytes > MAX_ITEM_DATA_BYTES) return null;
    normalized.push(normalizedTask);
  }
  return validateTodoTasks(normalized) ? null : normalized;
};

/** Clamp indentation after a local reorder, removal, or move. */
export const normalizeTodoDepths = (tasks: TodoTask[]): TodoTask[] => {
  if (!Array.isArray(tasks)) return [];
  let previousDepth = -1;
  return tasks.map(task => {
    const depth = Number.isSafeInteger(task?.depth) && task.depth > 0 ? task.depth : 0;
    const normalizedDepth = Math.min(depth, previousDepth + 1);
    previousDepth = normalizedDepth;
    return { ...task, depth: normalizedDepth };
  });
};
