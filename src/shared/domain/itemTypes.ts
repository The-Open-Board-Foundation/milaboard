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

export type BoardItemType = typeof BOARD_ITEM_TYPES[number];

export interface CardCapabilities {
  boardReference?: boolean;
  readOnlyOpen?: boolean;
  readOnlyMenu?: boolean;
  line?: boolean;
  container?: boolean;
  unsorted?: boolean;
  attachedComments?: boolean;
  reactions?: boolean;
  gitAttachments?: boolean;
}

export const ITEM_CAPABILITIES: Readonly<Record<BoardItemType, CardCapabilities>> = {
  arrow: { line: true },
  board: { boardReference: true, readOnlyOpen: true, readOnlyMenu: true, unsorted: true },
  color: { attachedComments: true, reactions: true, unsorted: true },
  column: { container: true, attachedComments: true, unsorted: true },
  comment: { unsorted: true },
  draw: { attachedComments: true },
  document: { attachedComments: true, reactions: true, gitAttachments: true, unsorted: true },
  file: { readOnlyOpen: true, readOnlyMenu: true, attachedComments: true, reactions: true, unsorted: true },
  link: { readOnlyMenu: true, attachedComments: true, reactions: true, unsorted: true },
  note: { attachedComments: true, reactions: true, gitAttachments: true, unsorted: true },
  shortcut: { boardReference: true, readOnlyOpen: true, readOnlyMenu: true },
  table: { attachedComments: true, reactions: true, unsorted: true },
  todo: { attachedComments: true, reactions: true, gitAttachments: true, unsorted: true }
};

const itemType = (value: unknown) => (
  typeof value === 'string' ? value : value !== null && typeof value === 'object' && 'type' in value ? value.type : undefined
);

export const hasItemCapability = (itemOrType: unknown, capability: keyof CardCapabilities) => {
  const type = itemType(itemOrType);
  return BOARD_ITEM_TYPE_SET.has(type) && ITEM_CAPABILITIES[type as BoardItemType][capability] === true;
};

export const supportsAttachedComments = (itemOrType: unknown) => hasItemCapability(itemOrType, 'attachedComments');
export const supportsItemReactions = (itemOrType: unknown) => hasItemCapability(itemOrType, 'reactions');

export const isContainerItem = (item: unknown) => item !== null && typeof item === 'object' && hasItemCapability(item, 'container');
export const isArrowItem = (item: unknown) => item !== null && typeof item === 'object' && hasItemCapability(item, 'line');
export const canBeColumnCard = (item: unknown) => Boolean(item) && !isContainerItem(item) && !isArrowItem(item);

export const supportsGitAttachments = (itemOrType: unknown) => hasItemCapability(itemOrType, 'gitAttachments');
