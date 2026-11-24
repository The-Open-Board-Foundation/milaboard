import { ITEM_TYPES } from './itemTypes';

export type BoardItemType = typeof ITEM_TYPES[keyof typeof ITEM_TYPES];

export type BoardItem = {
  id: string;
  x?: number;
  y?: number;
  section?: string;
  data: Record<string, unknown>;
} & (
  | { type: 'arrow' }
  | { type: 'board' }
  | { type: 'color' }
  | { type: 'column' }
  | { type: 'comment' }
  | { type: 'draw' }
  | { type: 'document' }
  | { type: 'file' }
  | { type: 'link' }
  | { type: 'note' }
  | { type: 'shortcut' }
  | { type: 'table' }
  | { type: 'todo' }
);

export type BoardOperation =
  | { type: 'board.background'; [key: string]: unknown }
  | { type: 'column.convert'; [key: string]: unknown }
  | { type: 'comment.delete' | 'comment.edit' | 'comment.post' | 'comment.react' | 'comment.thread.delete' | 'comment.thread.detach'; [key: string]: unknown }
  | { type: 'comments.clone'; [key: string]: unknown }
  | { type: 'item.react' | 'item.restoreTo' | 'item.translate'; [key: string]: unknown }
  | { type: 'labels.clone' | 'label.createAndAssign'; [key: string]: unknown }
  | { type: 'mention.clone'; [key: string]: unknown }
  | { type: 'note.convertType'; [key: string]: unknown }
  | { type: 'table.paste'; [key: string]: unknown }
  | { type: 'task.assign'; [key: string]: unknown }
  | { type: 'todos.cloneShared'; [key: string]: unknown };
