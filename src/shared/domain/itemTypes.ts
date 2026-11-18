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
export const BOARD_ITEM_TYPE_SET = new Set<any>(BOARD_ITEM_TYPES);

const ATTACHED_COMMENT_HOST_TYPES = new Set<any>([ITEM_TYPES.LINK, ITEM_TYPES.NOTE, ITEM_TYPES.DOCUMENT, ITEM_TYPES.FILE, ITEM_TYPES.TABLE, ITEM_TYPES.COLOR, ITEM_TYPES.TODO, ITEM_TYPES.COLUMN, ITEM_TYPES.DRAW]);
export const supportsAttachedComments = (itemOrType: any) => ATTACHED_COMMENT_HOST_TYPES.has(
  typeof itemOrType === 'string' ? itemOrType : itemOrType?.type
);

const ITEM_REACTION_TYPES = new Set<any>([ITEM_TYPES.DOCUMENT, ITEM_TYPES.LINK, ITEM_TYPES.NOTE, ITEM_TYPES.TABLE, ITEM_TYPES.TODO]);
export const supportsItemReactions = (itemOrType: any) => ITEM_REACTION_TYPES.has(
  typeof itemOrType === 'string' ? itemOrType : itemOrType?.type
);

export const isContainerItem = (item: any) => item?.type === ITEM_TYPES.COLUMN;
export const isArrowItem = (item: any) => item?.type === ITEM_TYPES.ARROW;
export const canBeColumnCard = (item: any) => Boolean(item) && !isContainerItem(item) && !isArrowItem(item);
