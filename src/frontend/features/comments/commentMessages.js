const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Collect canonical message arrays from a server board result, including column cards. */
export function collectAuthoritativeCommentMessages(boardPayloads) {
  const messagesByThreadId = new Map();
  for (const payload of Array.isArray(boardPayloads) ? boardPayloads : []) {
    for (const item of Array.isArray(payload?.items) ? payload.items : []) {
      if (item?.type === 'comment' && typeof item.id === 'string' && Array.isArray(item.data?.messages)) {
        messagesByThreadId.set(item.id, item.data.messages);
      }
      if (item?.type !== 'column' || !Array.isArray(item.data?.cards)) continue;
      for (const card of item.data.cards) {
        if (card?.type === 'comment' && typeof card.id === 'string' && Array.isArray(card.data?.messages)) {
          messagesByThreadId.set(card.id, card.data.messages);
        }
      }
    }
  }
  return messagesByThreadId;
}

/** Replace only server-owned messages on existing threads. Keep local card structure and content. */
export function applyAuthoritativeCommentMessages(items, messagesByThreadId) {
  if (!Array.isArray(items) || !(messagesByThreadId instanceof Map) || messagesByThreadId.size === 0) return items;
  let changed = false;
  const nextItems = items.map(item => {
    if (!isObject(item)) return item;
    if (item.type === 'comment' && messagesByThreadId.has(item.id)) {
      const messages = messagesByThreadId.get(item.id);
      if (JSON.stringify(item.data?.messages) === JSON.stringify(messages)) return item;
      changed = true;
      return { ...item, data: { ...(item.data || {}), messages: structuredClone(messages) } };
    }
    if (item.type !== 'column' || !Array.isArray(item.data?.cards)) return item;
    let cardsChanged = false;
    const cards = item.data.cards.map(card => {
      if (card?.type !== 'comment' || !messagesByThreadId.has(card.id)) return card;
      const messages = messagesByThreadId.get(card.id);
      if (JSON.stringify(card.data?.messages) === JSON.stringify(messages)) return card;
      cardsChanged = true;
      return { ...card, data: { ...(card.data || {}), messages: structuredClone(messages) } };
    });
    if (!cardsChanged) return item;
    changed = true;
    return { ...item, data: { ...item.data, cards } };
  });
  return changed ? nextItems : items;
}
