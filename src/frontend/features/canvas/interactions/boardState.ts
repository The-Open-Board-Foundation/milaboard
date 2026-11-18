export const restoreCancelledInteraction = (items: any, interaction: any) => {
  if (!['drag', 'resize', 'curve_arrow', 'anchor_arrow', 'move_arrow'].includes(interaction?.type)) return items;
  const before = new Map<any, any>((interaction?.itemsBefore || []).map((item: any) => [item.id, item]));
  const draggedIds = new Set<any>([...(interaction?.cancelDraggedIds || []), ...(interaction?.items || []).map((item: any) => item.id)]);
  const extractedItem = interaction?.rollbackDraggedItemId
    ? items.find((item: any) => item.id === interaction.rollbackDraggedItemId) : null;
  const restoreExtractedTodoTask = (currentHost: any, originalHost: any) => {
    if (!currentHost || !originalHost || typeof interaction?.card?.id !== 'string') return currentHost;
    const taskId = interaction.card.id;
    const originalTasks = Array.isArray(originalHost.data?.tasks) ? originalHost.data.tasks : [];
    const originalIndex = originalTasks.findIndex((task: any) => task?.id === taskId);
    const originalTask = originalIndex >= 0 ? originalTasks[originalIndex] : null;
    if (!originalTask) return currentHost;

    const currentTasks = Array.isArray(currentHost.data?.tasks) ? currentHost.data.tasks : [];
    const currentTaskExists = currentTasks.some((task: any) => task?.id === taskId);
    const placeholder = interaction.rollbackPlaceholderTask;
    const removePlaceholder = placeholder && currentTasks.some((task: any) => task?.id === placeholder.id
      && JSON.stringify(task) === JSON.stringify(placeholder));
    let nextTasks = removePlaceholder ? currentTasks.filter((task: any) => task?.id !== placeholder.id) : [...currentTasks];
    if (!currentTaskExists) {
      const movedTask = extractedItem?.data?.tasks?.find((task: any) => task?.id === taskId);
      const task = movedTask ? { ...movedTask, depth: originalTask.depth } : originalTask;
      const nextOriginalId = originalTasks.slice(originalIndex + 1)
        .find((candidate: any) => candidate?.id !== placeholder?.id && nextTasks.some((current: any) => current?.id === candidate?.id))?.id;
      const previousOriginalId = originalTasks.slice(0, originalIndex).reverse()
        .find((candidate: any) => nextTasks.some((current: any) => current?.id === candidate?.id))?.id;
      const nextIndex = nextOriginalId
        ? nextTasks.findIndex((current: any) => current?.id === nextOriginalId)
        : previousOriginalId
          ? nextTasks.findIndex((current: any) => current?.id === previousOriginalId) + 1
          : Math.min(originalIndex, nextTasks.length);
      nextTasks.splice(nextIndex, 0, task);
    }

    // Removing a parent task normalizes following depths. Restore only depth
    // values that still match that extraction result. Keep other live edits.
    const extractedDepths = new Map<any, any>(normalizeTasks(originalTasks.filter((task: any) => task?.id !== taskId))
      .map((task: any) => [task.id, task.depth]));
    const originalById = new Map<any, any>(originalTasks.map((task: any) => [task.id, task]));
    nextTasks = nextTasks.map((task: any) => {
      const original = originalById.get(task?.id);
      if (!original || task.id === taskId || task.depth !== extractedDepths.get(task.id)) return task;
      return { ...task, depth: original.depth };
    });
    nextTasks = normalizeTasks(nextTasks);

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
    return { ...currentHost, data: {
      ...currentHost.data,
      tasks: nextTasks,
      ...(nextThreads.length ? { attachedComments: nextThreads } : {})
    } };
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
  return items.flatMap((item: any) => {
    const original = before.get(item.id);
    if (['drag', 'resize'].includes(interaction?.type) && interaction.legacyCurvePromotions?.has(item.id) && original) {
      const data = { ...item.data };
      for (const field of ['cpOffset', 'lineCurve']) {
        if (Object.hasOwn(original.data || {}, field)) data[field] = original.data[field];
        else delete data[field];
      }
      return [{ ...item, data }];
    }
    if (interaction?.type === 'drag' && draggedIds.has(item.id)) {
      if (!original) return [];
      const restored = { ...item, x: original.x, y: original.y };
      if (Object.prototype.hasOwnProperty.call(original, 'section')) restored.section = original.section;
      else delete restored.section;
      return [restored];
    }
    if (interaction?.type === 'resize' && item.id === interaction.itemId && original) {
      const data = { ...item.data };
      for (const field of ['width', 'widthGU', 'height', 'minHeight', 'autoHeight', 'minHeightGU', 'maxHeightGU', 'media', 'imageFrameSize', 'mediaOnlyDisplay']) {
        if (Object.hasOwn(original.data || {}, field)) data[field] = original.data[field];
        else delete data[field];
      }
      return [{ ...item, data }];
    }
    if (interaction?.type === 'curve_arrow' && item.id === interaction.itemId && original) {
      const data = { ...item.data };
      for (const field of ['cpOffset', 'lineCurve']) {
        if (Object.hasOwn(original.data || {}, field)) data[field] = original.data[field];
        else delete data[field];
      }
      return [{ ...item, data }];
    }
    if (interaction?.type === 'anchor_arrow' && item.id === interaction.itemId && original) {
      const data = { ...item.data };
      if (interaction.legacyCurvePromotions?.has(item.id)) for (const field of ['cpOffset', 'lineCurve']) {
        if (Object.hasOwn(original.data || {}, field)) data[field] = original.data[field];
        else delete data[field];
      }
      const endpoint = interaction.anchor === 'start' ? 'start' : 'end';
      const anchorField = `${endpoint}Anchor`;
      const restoredData = {
        ...data,
        [`${endpoint}Id`]: original.data?.[`${endpoint}Id`],
        [`${endpoint}Point`]: original.data?.[`${endpoint}Point`]
      };
      if (Object.hasOwn(original.data || {}, anchorField)) restoredData[anchorField] = original.data[anchorField];
      else delete restoredData[anchorField];
      return [{ ...item, data: {
        ...restoredData
      } }];
    }
    if (interaction?.type === 'move_arrow' && item.id === interaction.itemId && original) {
      return [{ ...item, data: { ...item.data, startPoint: original.data?.startPoint, endPoint: original.data?.endPoint } }];
    }
    if (interaction?.type === 'drag' && item.id === interaction.containerId && original) {
      if (interaction.containerType === 'column' && interaction.sourceCardId) {
        const originalCard = original.data?.cards?.find((card: any) => card.id === interaction.sourceCardId);
        return [{ ...item, data: { ...item.data, cards: (item.data.cards || []).map((card: any) => (
          card.id === interaction.sourceCardId && originalCard
            ? restoreExtractedTodoTask(card, originalCard)
            : card
        )) } }];
      }
      if (interaction.containerType === 'column') {
        const originalCards = original.data?.cards || [];
        const currentCards = [...(item.data.cards || [])];
        const movedCardId = interaction.card?.id;
        if (movedCardId && !currentCards.some(card => card.id === movedCardId)) {
          const originalIndex = originalCards.findIndex((card: any) => card.id === movedCardId);
          if (originalIndex >= 0) currentCards.splice(originalIndex, 0, originalCards[originalIndex]);
        }
        return [{ ...item, data: { ...item.data, cards: currentCards } }];
      }
      if (interaction.containerType === 'todo') {
        return [restoreExtractedTodoTask(item, original)];
      }
    }
    return [item];
  });
};
