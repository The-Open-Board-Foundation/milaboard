import type { SelectionTarget } from '../../boards/nestedSelection';

const CURVE_FIELDS = ['cpOffset', 'lineCurve'];
const RESIZE_FIELDS = ['width', 'widthGU', 'height', 'minHeight', 'autoHeight', 'minHeightGU', 'maxHeightGU', 'media', 'imageFrameSize', 'mediaOnlyDisplay'];

/** Copy the listed fields from the original data, or remove them when the original did not have them. */
const restoreDataFields = (data: any, originalData: any, fields: string[]) => {
  for (const field of fields) {
    if (Object.hasOwn(originalData || {}, field)) data[field] = originalData[field];
    else delete data[field];
  }
  return data;
};

const normalizeTasks = (tasks: any) => {
  let previousDepth = -1;
  return tasks.map((task: any) => {
    const depth = Number.isSafeInteger(task?.depth) && task.depth > 0 ? task.depth : 0;
    const normalizedDepth = Math.min(depth, previousDepth + 1);
    previousDepth = normalizedDepth;
    return { ...task, depth: normalizedDepth };
  });
};

const taskList = (host: any) => (Array.isArray(host?.data?.tasks) ? host.data.tasks : []);

const reinsertTaskIndex = (originalTasks: any[], originalIndex: number, nextTasks: any[], placeholder: any) => {
  const hasTask = (candidate: any) => nextTasks.some((current: any) => current?.id === candidate?.id);
  const nextOriginalId = originalTasks.slice(originalIndex + 1)
    .find((candidate: any) => candidate?.id !== placeholder?.id && hasTask(candidate))?.id;
  if (nextOriginalId) return nextTasks.findIndex((current: any) => current?.id === nextOriginalId);
  const previousOriginalId = originalTasks.slice(0, originalIndex).reverse().find(hasTask)?.id;
  if (previousOriginalId) return nextTasks.findIndex((current: any) => current?.id === previousOriginalId) + 1;
  return Math.min(originalIndex, nextTasks.length);
};

// Removing a parent task normalizes following depths. Restore only depth
// values that still match that extraction result. Keep other live edits.
const restoreExtractedDepths = (nextTasks: any[], originalTasks: any[], taskId: any) => {
  const extractedDepths = new Map<any, any>(normalizeTasks(originalTasks.filter((task: any) => task?.id !== taskId))
    .map((task: any) => [task.id, task.depth]));
  const originalById = new Map<any, any>(originalTasks.map((task: any) => [task.id, task]));
  return normalizeTasks(nextTasks.map((task: any) => {
    const original = originalById.get(task?.id);
    if (!original || task.id === taskId || task.depth !== extractedDepths.get(task.id)) return task;
    return { ...task, depth: original.depth };
  }));
};

const mergeMovedThreads = (currentHost: any, extractedItem: any, taskId: any) => {
  const movedThreads = Array.isArray(extractedItem?.data?.attachedComments)
    ? extractedItem.data.attachedComments.filter((thread: any) => thread?.taskId === taskId) : [];
  const nextThreads = Array.isArray(currentHost.data?.attachedComments)
    ? [...currentHost.data.attachedComments] : [];
  const knownThreadIds = new Set<any>(nextThreads.map(thread => thread?.id).filter(Boolean));
  for (const thread of movedThreads) {
    if (typeof thread?.id === 'string' && !knownThreadIds.has(thread.id)) {
      nextThreads.push(thread);
      knownThreadIds.add(thread.id);
    }
  }
  return nextThreads;
};

const tasksWithoutPlaceholder = (currentTasks: any[], placeholder: any) => {
  const removePlaceholder = placeholder && currentTasks.some((task: any) => task?.id === placeholder.id
    && JSON.stringify(task) === JSON.stringify(placeholder));
  return removePlaceholder ? currentTasks.filter((task: any) => task?.id !== placeholder.id) : [...currentTasks];
};

const restoreExtractedTodoTask = (interaction: any, extractedItem: any, currentHost: any, originalHost: any) => {
  if (!currentHost || !originalHost || typeof interaction?.card?.id !== 'string') return currentHost;
  const taskId = interaction.card.id;
  const originalTasks = taskList(originalHost);
  const originalIndex = originalTasks.findIndex((task: any) => task?.id === taskId);
  const originalTask = originalIndex >= 0 ? originalTasks[originalIndex] : null;
  if (!originalTask) return currentHost;

  const currentTasks = taskList(currentHost);
  const placeholder = interaction.rollbackPlaceholderTask;
  const nextTasks = tasksWithoutPlaceholder(currentTasks, placeholder);
  if (!currentTasks.some((task: any) => task?.id === taskId)) {
    const movedTask = extractedItem?.data?.tasks?.find((task: any) => task?.id === taskId);
    const task = movedTask ? { ...movedTask, depth: originalTask.depth } : originalTask;
    nextTasks.splice(reinsertTaskIndex(originalTasks, originalIndex, nextTasks, placeholder), 0, task);
  }

  const nextThreads = mergeMovedThreads(currentHost, extractedItem, taskId);
  return { ...currentHost, data: {
    ...currentHost.data,
    tasks: restoreExtractedDepths(nextTasks, originalTasks, taskId),
    ...(nextThreads.length ? { attachedComments: nextThreads } : {})
  } };
};

const restoreDraggedItem = (item: any, original: any) => {
  if (!original) return [];
  const restored = { ...item, x: original.x, y: original.y };
  if (Object.prototype.hasOwnProperty.call(original, 'section')) restored.section = original.section;
  else delete restored.section;
  return [restored];
};

const restoreArrowAnchor = (item: any, original: any, interaction: any) => {
  const data = { ...item.data };
  if (interaction.legacyCurvePromotions?.has(item.id)) restoreDataFields(data, original.data, CURVE_FIELDS);
  const endpoint = interaction.anchor === 'start' ? 'start' : 'end';
  const anchorField = `${endpoint}Anchor`;
  const restoredData = {
    ...data,
    [`${endpoint}Id`]: original.data?.[`${endpoint}Id`],
    [`${endpoint}Point`]: original.data?.[`${endpoint}Point`]
  };
  restoreDataFields(restoredData, original.data, [anchorField]);
  return [{ ...item, data: { ...restoredData } }];
};

const restoreColumnCards = (item: any, original: any, interaction: any, restoreTodo: (current: any, before: any) => any) => {
  if (interaction.sourceCardId) {
    const originalCard = original.data?.cards?.find((card: any) => card.id === interaction.sourceCardId);
    return [{ ...item, data: { ...item.data, cards: (item.data.cards || []).map((card: any) => (
      card.id === interaction.sourceCardId && originalCard
        ? restoreTodo(card, originalCard)
        : card
    )) } }];
  }
  const originalCards = original.data?.cards || [];
  const currentCards = [...(item.data.cards || [])];
  const movedIds = new Set(interaction.columnCardIds ?? [interaction.card?.id]);
  const currentIds = new Set(currentCards.map(card => card.id));
  originalCards.forEach((card: any, index: number) => {
    if (movedIds.has(card.id) && !currentIds.has(card.id)) currentCards.splice(index, 0, card);
  });
  return [{ ...item, data: { ...item.data, cards: currentCards } }];
};

const restoreDragContainer = (item: any, original: any, interaction: any, restoreTodo: (current: any, before: any) => any) => {
  if (interaction.containerType === 'column') return restoreColumnCards(item, original, interaction, restoreTodo);
  if (interaction.containerType === 'todo') return [restoreTodo(item, original)];
  return null;
};

/** Restore one item for the interaction that targets it. Returns null when the item is not affected. */
const restoreTargetedItem = (item: any, original: any, interaction: any, restoreTodo: (current: any, before: any) => any) => {
  const type = interaction.type;
  if (type === 'drag') return item.id === interaction.containerId ? restoreDragContainer(item, original, interaction, restoreTodo) : null;
  if (item.id !== interaction.itemId) return null;
  if (type === 'resize') return [{ ...item, data: restoreDataFields({ ...item.data }, original.data, RESIZE_FIELDS) }];
  if (type === 'curve_arrow') return [{ ...item, data: restoreDataFields({ ...item.data }, original.data, CURVE_FIELDS) }];
  if (type === 'anchor_arrow') return restoreArrowAnchor(item, original, interaction);
  if (type === 'move_arrow') {
    return [{ ...item, data: { ...item.data, startPoint: original.data?.startPoint, endPoint: original.data?.endPoint } }];
  }
  return null;
};

export const restoreCancelledInteraction = (items: any, interaction: any) => {
  if (!['drag', 'resize', 'curve_arrow', 'anchor_arrow', 'move_arrow'].includes(interaction?.type)) return items;
  const before = new Map<any, any>((interaction?.itemsBefore || []).map((item: any) => [item.id, item]));
  const draggedIds = new Set<any>([...(interaction?.cancelDraggedIds || []), ...(interaction?.items || []).map((item: any) => item.id)]);
  const mixedColumns = new Map<string, string[]>();
  for (const target of (interaction.mixedTargets ?? []) as SelectionTarget[]) {
    if (!target.columnId) continue;
    const ids = mixedColumns.get(target.columnId);
    if (ids) ids.push(target.cardId);
    else mixedColumns.set(target.columnId, [target.cardId]);
  }
  const extractedItem = interaction?.rollbackDraggedItemId
    ? items.find((item: any) => item.id === interaction.rollbackDraggedItemId) : null;
  const restoreTodo = (currentHost: any, originalHost: any) => (
    restoreExtractedTodoTask(interaction, extractedItem, currentHost, originalHost)
  );
  return items.flatMap((item: any) => {
    const original = before.get(item.id);
    if (['drag', 'resize'].includes(interaction.type) && interaction.legacyCurvePromotions?.has(item.id) && original) {
      item = { ...item, data: restoreDataFields({ ...item.data }, original.data, CURVE_FIELDS) };
    }
    if (interaction.type === 'drag' && draggedIds.has(item.id)) return restoreDraggedItem(item, original);
    const movedCards = mixedColumns.get(item.id);
    if (original && movedCards && item.type === 'column') {
      return restoreColumnCards(item, original, { columnCardIds: movedCards }, restoreTodo);
    }
    return (original && restoreTargetedItem(item, original, interaction, restoreTodo)) || [item];
  });
};
