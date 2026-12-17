import { validateTodoTasks } from '../domain/todoContent';
import { validOptionalString, validOptionalBoolean, validAccentColor } from '../domain/cardValidation';
import { getSafeItemDimension } from '../domain/cardDimensions';
import type { ItemRecord, SharedCardDefinition } from './types';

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

const card = {
  type: 'todo',
  order: 30,
  domainOrder: 130,
  capabilities: { attachedComments: true, reactions: true, gitAttachments: true, unsorted: true },
  validateData: validateTodoData,
  geometry: {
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

declare module './types' {
  interface CardModules { todo: typeof card }
}

export default card;
