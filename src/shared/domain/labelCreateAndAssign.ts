import { isItemAccentColor } from './itemColor';
import { MAX_BOARD_ITEMS } from './limits';

const ID_PATTERN = /^[0-9A-Za-z_-]{1,128}$/;
const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);

export const LABEL_CREATE_AND_ASSIGN_OPERATION = 'labels.createAndAssign';

export const validateLabelCreateAndAssignOperation = (operation: unknown) => {
  if (!isObject(operation) || operation.type !== LABEL_CREATE_AND_ASSIGN_OPERATION
      || Object.keys(operation).some(key => !['type', 'boardId', 'label', 'targets'].includes(key))
      || typeof operation.boardId !== 'string' || !ID_PATTERN.test(operation.boardId)
      || !isObject(operation.label)
      || Object.keys(operation.label).some(key => !['name', 'color'].includes(key))
      || typeof operation.label.name !== 'string'
      || !operation.label.name.trim() || operation.label.name.trim().length > 30
      || !isItemAccentColor(operation.label.color)
      || !Array.isArray(operation.targets) || operation.targets.length < 1
      || operation.targets.length > MAX_BOARD_ITEMS) {
    return 'Invalid create-and-assign label operation.';
  }
  const targetIds = new Set<string>();
  for (const target of operation.targets) {
    if (!isObject(target) || Object.keys(target).some(key => !['itemId', 'containerId'].includes(key))
        || typeof target.itemId !== 'string' || !ID_PATTERN.test(target.itemId)
        || (target.containerId !== undefined
          && (typeof target.containerId !== 'string' || !ID_PATTERN.test(target.containerId)))
        || targetIds.has(target.itemId)) {
      return 'Invalid create-and-assign label target.';
    }
    targetIds.add(target.itemId);
  }
  return null;
};
