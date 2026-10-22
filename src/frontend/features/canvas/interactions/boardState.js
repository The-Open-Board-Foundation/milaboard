export const restoreCancelledInteraction = (items, interaction) => {
  if (!['drag', 'resize', 'curve_arrow', 'anchor_arrow', 'move_arrow'].includes(interaction?.type)) return items;
  const before = new Map((interaction?.itemsBefore || []).map(item => [item.id, item]));
  const draggedIds = new Set([...(interaction?.cancelDraggedIds || []), ...(interaction?.items || []).map(item => item.id)]);
  return items.flatMap(item => {
    const original = before.get(item.id);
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
      return [{ ...item, data: { ...item.data, cpOffset: original.data?.cpOffset } }];
    }
    if (interaction?.type === 'anchor_arrow' && item.id === interaction.itemId && original) {
      const endpoint = interaction.anchor === 'start' ? 'start' : 'end';
      return [{ ...item, data: {
        ...item.data,
        [`${endpoint}Id`]: original.data?.[`${endpoint}Id`],
        [`${endpoint}Point`]: original.data?.[`${endpoint}Point`]
      } }];
    }
    if (interaction?.type === 'move_arrow' && item.id === interaction.itemId && original) {
      return [{ ...item, data: { ...item.data, startPoint: original.data?.startPoint, endPoint: original.data?.endPoint } }];
    }
    if (interaction?.type === 'drag' && item.id === interaction.containerId && original) {
      if (interaction.containerType === 'column' && interaction.sourceCardId) {
        const originalCard = original.data?.cards?.find(card => card.id === interaction.sourceCardId);
        return [{ ...item, data: { ...item.data, cards: (item.data.cards || []).map(card => card.id === interaction.sourceCardId && originalCard
          ? { ...card, data: { ...card.data, tasks: originalCard.data?.tasks } }
          : card) } }];
      }
      if (interaction.containerType === 'column') {
        const originalCards = original.data?.cards || [];
        const currentCards = [...(item.data.cards || [])];
        const movedCardId = interaction.card?.id;
        if (movedCardId && !currentCards.some(card => card.id === movedCardId)) {
          const originalIndex = originalCards.findIndex(card => card.id === movedCardId);
          if (originalIndex >= 0) currentCards.splice(originalIndex, 0, originalCards[originalIndex]);
        }
        return [{ ...item, data: { ...item.data, cards: currentCards } }];
      }
      if (interaction.containerType === 'todo') {
        return [{ ...item, data: { ...item.data, tasks: original.data?.tasks } }];
      }
    }
    return [item];
  });
};
