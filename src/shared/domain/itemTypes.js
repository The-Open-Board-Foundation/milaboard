export const ITEM_TYPES = Object.freeze({
  ARROW: 'arrow',
  BOARD: 'board',
  COLOR: 'color',
  COLUMN: 'column',
  COMMENT: 'comment',
  DRAW: 'draw',
  DOCUMENT: 'document',
  FILE: 'file',
  LINK: 'link',
  NOTE: 'note',
  SHORTCUT: 'shortcut',
  TABLE: 'table',
  TODO: 'todo'
});

export const BOARD_ITEM_TYPES = Object.freeze(Object.values(ITEM_TYPES));
export const BOARD_ITEM_TYPE_SET = new Set(BOARD_ITEM_TYPES);

const ATTACHED_COMMENT_HOST_TYPES = new Set([ITEM_TYPES.LINK, ITEM_TYPES.NOTE, ITEM_TYPES.DOCUMENT]);
export const supportsAttachedComments = itemOrType => ATTACHED_COMMENT_HOST_TYPES.has(
  typeof itemOrType === 'string' ? itemOrType : itemOrType?.type
);

export const isContainerItem = (item) => item?.type === ITEM_TYPES.COLUMN;
export const isArrowItem = (item) => item?.type === ITEM_TYPES.ARROW;
export const canBeColumnCard = (item) => Boolean(item) && !isContainerItem(item) && !isArrowItem(item);
