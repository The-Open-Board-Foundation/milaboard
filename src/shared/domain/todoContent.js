import { MAX_ITEM_DATA_BYTES } from './limits.js';
import { isPlainTextNoteWithinLimits, validateNoteContent } from './noteContent.js';
import { isValidTaskDue } from './taskDueDate.js';

const TASK_ID_PATTERN = /^[0-9A-Za-z_-]{1,128}$/;
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const keysOnly = (value, allowed) => Object.keys(value).every(key => allowed.includes(key));

export const validateTodoContent = content => {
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
  const content = [];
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

/** @param {{id: string, text?: string, completed?: boolean, depth?: number}} task
 * @returns {{id: string, content: object, completed: boolean, depth: number, due?: {date: string}|{at: string}}}
 */
export const createTodoTask = ({ id, text = '', completed = false, depth = 0 }) => ({
  id,
  content: createTodoContent(text),
  completed,
  depth
});

export const getTodoTaskContent = task => (
  isObject(task) && !validateTodoContent(task.content) ? task.content : null
);

export const getTodoTaskText = task => {
  const content = getTodoTaskContent(task);
  if (content) {
    const inline = content.content[0].content || [];
    return inline.map(node => node.type === 'text' ? node.text
      : node.type === 'mention' ? `@${node.attrs?.label || ''}`
        : '\n').join('');
  }
  return isObject(task) && !Object.hasOwn(task, 'content') && typeof task.text === 'string' ? task.text : '';
};

export const validateTodoTasks = tasks => {
  if (!Array.isArray(tasks)) return 'To-do tasks must be an array.';
  const taskIds = new Set();
  let previousDepth = -1;
  for (const task of tasks) {
    if (!isObject(task) || !keysOnly(task, ['id', 'content', 'completed', 'depth', 'due'])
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
    previousDepth = task.depth;
  }
  return null;
};

/** Convert authoring input into the one persisted task representation. */
export const normalizeTodoTasks = tasks => {
  if (!Array.isArray(tasks)) return null;
  const normalized = [];
  let tasksBytes = 2;
  for (const task of tasks) {
    if (!isObject(task) || !keysOnly(task, ['id', 'text', 'content', 'completed', 'depth', 'due'])
        || Object.hasOwn(task, 'text') === Object.hasOwn(task, 'content')) return null;
    if (Object.hasOwn(task, 'text') && !isPlainTextNoteWithinLimits(task.text)) return null;
    if (Object.hasOwn(task, 'due') && !isValidTaskDue(task.due)) return null;
    const normalizedTask = {
      id: task.id,
      content: Object.hasOwn(task, 'text') ? createTodoContent(task.text) : task.content,
      completed: task.completed,
      depth: task.depth === undefined ? 0 : task.depth,
      ...(Object.hasOwn(task, 'due') ? {
        due: Object.hasOwn(task.due, 'date') ? { date: task.due.date } : { at: task.due.at }
      } : {})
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
export const normalizeTodoDepths = tasks => {
  if (!Array.isArray(tasks)) return [];
  let previousDepth = -1;
  return tasks.map(task => {
    const depth = Number.isSafeInteger(task?.depth) && task.depth > 0 ? task.depth : 0;
    const normalizedDepth = Math.min(depth, previousDepth + 1);
    previousDepth = normalizedDepth;
    return { ...task, depth: normalizedDepth };
  });
};
