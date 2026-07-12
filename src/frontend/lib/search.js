const SEARCHABLE_TYPES = new Set(['note', 'board', 'shortcut', 'column', 'todo']);

const textFor = (item) => {
  const data = item.data || {};
  const parts = [data.label, data.title, data.text];
  if (item.type === 'column') {
    for (const card of data.cards || []) {
      const cardData = card.data || card;
      parts.push(cardData.label, cardData.title, cardData.text);
    }
  }
  if (item.type === 'todo') {
    for (const task of data.tasks || []) parts.push(task.text);
  }
  return parts.filter(Boolean).join(' ');
};

export function searchBoardItems(items, query) {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return [];

  return items
    .filter((item) => SEARCHABLE_TYPES.has(item.type))
    .map((item) => ({ item, text: textFor(item) }))
    .filter(({ text }) => {
      const normalized = text.toLocaleLowerCase();
      return terms.every((term) => normalized.includes(term));
    });
}

export function getSearchResultLabel(item) {
  const data = item.data || {};
  const firstTask = item.type === 'todo' && data.tasks?.find((task) => task.text?.trim())?.text.trim();
  return data.label || data.title || data.text?.trim().split('\n')[0] || firstTask || (item.type === 'note' ? 'Empty note' : 'Untitled');
}
