export const ITEM_TYPES = Object.freeze({
  ARROW: 'arrow',
  BOARD: 'board',
  COLUMN: 'column',
  DRAW: 'draw',
  LINK: 'link',
  NOTE: 'note',
  SHORTCUT: 'shortcut',
  TODO: 'todo'
});

export const BOARD_ITEM_TYPES = Object.freeze(Object.values(ITEM_TYPES));
export const BOARD_ITEM_TYPE_SET = new Set(BOARD_ITEM_TYPES);

export const isContainerItem = (item) => item?.type === ITEM_TYPES.COLUMN;
export const isArrowItem = (item) => item?.type === ITEM_TYPES.ARROW;
export const canBeColumnCard = (item) => Boolean(item) && !isContainerItem(item) && !isArrowItem(item);
