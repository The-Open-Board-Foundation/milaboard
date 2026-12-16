import { createElement, Fragment } from 'react';
import { createId } from '../../../shared/id';
import { createTodoTask } from '../../../shared/domain/todoContent';
import { getDefaultItemDimensions } from '../../../shared/domain/itemGeometry';
import { BoardTool } from '../BoardTool';
import { TodoCard } from '../../features/todos/TodoCard';
import { TodoToolbarIcon } from '../toolbarIcons';
import type { CardDefinition, CardSidebarDefinition } from '../cardConfiguration';
import { TodoSelectedSidebar } from './todoViews';

export const todoToolbar = { id: 'todo', label: 'To-do', icon: TodoToolbarIcon } as const;

export const todoSidebar: CardSidebarDefinition = {
  selected: slots => createElement(TodoSelectedSidebar, slots),
  editing: slots => createElement(Fragment, null, slots.shared, slots.color, slots.formatting)
};

export class TodoTool extends BoardTool {
  constructor() {
    super('todo', 'To-do', null);
  }

  getInitialData() {
    return {
      tasks: [createTodoTask({ id: createId() })],
      title: '',
      showTitle: false,
      titlePromptDismissed: false,
      ...getDefaultItemDimensions(this.type)
    };
  }

}

export const todoCard: CardDefinition = { type: 'todo', component: TodoCard, sidebar: todoSidebar, createTool: () => new TodoTool(), editOnCreate: true, toolbar: [todoToolbar] };
