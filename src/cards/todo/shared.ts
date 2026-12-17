import { validateTodoTasks } from '../../shared/domain/todoContent';
import { validOptionalString, validOptionalBoolean, validAccentColor } from '../../shared/domain/cardValidation';
import { COLUMN_CARD_FRAME, getSafeItemDimension } from '../../shared/domain/cardDimensions';
import type { ItemRecord, SharedCardDefinition } from '../../shared/cards/types';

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
