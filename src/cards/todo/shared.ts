import { clean, heading, markdownHeading, MAX_EXPORT_OUTPUT_BYTES } from '../../shared/domain/linearExport';
import { noteToMarkdown } from '../../shared/domain/noteTextExport';
import { boundedLabel } from '../../shared/domain/searchFields';
import { validateTodoTasks, getTodoTaskContent, getTodoTaskText } from '../../shared/domain/todoContent';
import { validOptionalString, validOptionalBoolean, validAccentColor } from '../../shared/domain/cardValidation';
import { COLUMN_CARD_FRAME, getSafeItemDimension } from '../../shared/domain/cardDimensions';
import type { ItemRecord, SharedCardDefinition, LinearData } from '../../shared/cards/types';

const validateTodoData = (item: ItemRecord, data: ItemRecord): string | null => {
  const taskError = validateTodoTasks(data.tasks);
  if (taskError) return taskError;
  if (!validAccentColor(data.color)) {
    return `To-do ${item.id || ''} has an invalid accent color.`;
  }
  if (!validOptionalString(data, 'title') || !validOptionalBoolean(data, 'showTitle')
    || !validOptionalBoolean(data, 'titlePromptDismissed') || !validOptionalBoolean(data, 'deleteTasksDismissed')) {
    return `To-do ${item.id || ''} has invalid settings.`;
  }
  return null;
};

const listLines = (data: LinearData, format: string) => {
  const lines: string[] = [];
  let bytes = 0;
  for (const task of Array.isArray(data?.tasks) ? data.tasks : []) {
    const text = format === 'markdown'
      ? noteToMarkdown({ content: task?.content })
      : getTodoTaskText(task);
    const marker = format === 'markdown'
      ? (task?.completed ? '- [x] ' : '- [ ] ')
      : (task?.completed ? '[x] ' : '[ ] ');
    const depth = Number.isSafeInteger(task?.depth) && task.depth > 0 ? '  '.repeat(task.depth) : '';
    const continuation = ' '.repeat(depth.length + marker.length);
    const line = text.split('\n').map((part: string, index: number) => `${index === 0 ? depth + marker : continuation}${part}`).join('\n');
    bytes += new TextEncoder().encode(line).byteLength;
    if (bytes > MAX_EXPORT_OUTPUT_BYTES) throw new RangeError('This document exceeds the 10 MiB export limit.');
    lines.push(line);
  }
  return lines;
};

function appendWordTodo(data: LinearData, blocks: unknown[]) {
  const tasks = Array.isArray(data?.tasks) ? data.tasks : [];
  if (data?.showTitle === true && data.title) blocks.push(heading(data.title, 3));
  const content = tasks.map((task) => {
    const taskContent = getTodoTaskContent(task);
    if (!taskContent) throw new TypeError('A task contains invalid content and cannot be exported.');
    return {
      type: 'taskItem',
      attrs: { checked: task.completed === true, depth: Number.isSafeInteger(task.depth) ? Math.max(0, task.depth) : 0 },
      content: taskContent.content
    };
  });
  if (content.length) blocks.push({ type: 'taskList', content });
}

const card = {
  searchLabel: (data, display) => boundedLabel(data.title) || boundedLabel(display()) || 'To-do list',
  toLinearExport: (data, { format }) => {
    const tasks = listLines(data, format).join('\n');
    const title = clean(data.title);
    if (data.showTitle !== true || !title) return tasks;
    return [format === 'markdown' ? markdownHeading(title, 3) : title, tasks].filter(Boolean).join('\n\n');
  },
  toWordBlocks: data => {
    const blocks: unknown[] = [];
    appendWordTodo(data, blocks);
    return blocks;
  },
  type: 'todo',
  surface: 'framed',
  dragShadow: true,
  unsortedFrame: 'panelWithCardSelection',
  order: 30,
  domainOrder: 130,
  capabilities: { attachedComments: true, reactions: true, gitAttachments: true, unsorted: true },
  validateData: validateTodoData,
  geometry: {
    emptyColumnSlotHeight: ({ saved }) => saved.height + 2 * COLUMN_CARD_FRAME,
    column: ({ rowWidth, saved }) => ({ width: rowWidth, height: Math.max(72, saved.height) }),
    defaults: Object.freeze({ width: 338, height: 68 }),
    measure: (data, fallback) => ({
      width: getSafeItemDimension(data.width, fallback.width),
      height: Math.max(68, getSafeItemDimension(data.height, fallback.height))
    })
  },
  toolbar: [
    { id: 'todo', section: 'cards', order: 30, iconShape: 'medium' }
  ]
} as const satisfies SharedCardDefinition;

declare module '../../shared/cards/types' {
  interface CardModules { todo: typeof card }
}

export default card;
