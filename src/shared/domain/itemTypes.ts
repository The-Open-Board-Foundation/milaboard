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
export const BOARD_ITEM_TYPE_SET = new Set<unknown>(BOARD_ITEM_TYPES);

const ATTACHED_COMMENT_HOST_TYPES = new Set<unknown>([ITEM_TYPES.LINK, ITEM_TYPES.NOTE, ITEM_TYPES.DOCUMENT, ITEM_TYPES.FILE, ITEM_TYPES.TABLE, ITEM_TYPES.COLOR, ITEM_TYPES.TODO, ITEM_TYPES.COLUMN, ITEM_TYPES.DRAW]);
const itemType = (value: unknown) => (
  typeof value === 'string' ? value : value !== null && typeof value === 'object' && 'type' in value ? value.type : undefined
);

export const supportsAttachedComments = (itemOrType: unknown) => ATTACHED_COMMENT_HOST_TYPES.has(itemType(itemOrType));

const ITEM_REACTION_TYPES = new Set<unknown>([ITEM_TYPES.DOCUMENT, ITEM_TYPES.LINK, ITEM_TYPES.NOTE, ITEM_TYPES.TABLE, ITEM_TYPES.TODO]);
export const supportsItemReactions = (itemOrType: unknown) => ITEM_REACTION_TYPES.has(itemType(itemOrType));

export const isContainerItem = (item: unknown) => item !== null && typeof item === 'object' && 'type' in item && item.type === ITEM_TYPES.COLUMN;
export const isArrowItem = (item: unknown) => item !== null && typeof item === 'object' && 'type' in item && item.type === ITEM_TYPES.ARROW;
export const canBeColumnCard = (item: unknown) => Boolean(item) && !isContainerItem(item) && !isArrowItem(item);

const GIT_ATTACHMENT_TYPES = new Set<unknown>([ITEM_TYPES.NOTE, ITEM_TYPES.TODO, ITEM_TYPES.DOCUMENT]);
export const supportsGitAttachments = (itemOrType: unknown) => GIT_ATTACHMENT_TYPES.has(itemType(itemOrType));
