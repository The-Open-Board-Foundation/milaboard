import { createElement } from 'react';
import { createId } from '../../shared/id';
import { createTodoTask } from '../../shared/domain/todoContent';
import { getDefaultItemDimensions } from '../../shared/domain/itemGeometry';
import { BoardTool } from '../../frontend/tools/BoardTool';
import { TodoCard } from '../../frontend/features/todos/TodoCard';
import { TodoToolbarIcon } from '../../frontend/tools/toolbarIcons';
import type { CardDefinition, CardSidebarDefinition } from '../../frontend/tools/cardConfiguration';
import { TodoEditingSidebar, TodoSelectedSidebar } from './todoViews';

export const todoToolbar = { id: 'todo', label: 'To-do', icon: TodoToolbarIcon } as const;

export const todoSidebar: CardSidebarDefinition = {
  labelEditorMode: 'todo',
  selected: slots => createElement(TodoSelectedSidebar, slots),
  editing: slots => createElement(TodoEditingSidebar, slots)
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

export const todoCard: CardDefinition = { type: 'todo', presentation: {
    selection: 'any',
    taskActions: entry => entry.selectedTaskId ? {
      dueVisible: entry.selectedTaskShowDueDate,
      onToggleDueDate: entry.toggleTaskDueDate,
      onAssign: entry.openAssignments
    } : undefined,
    taskComment: (entry, mode) =>
    (mode === 'todo' ? entry.commentOnEditingTask : undefined)
    || (entry.selectedTaskId ? entry.commentOnTask : undefined) }, component: TodoCard, sidebar: todoSidebar, menu: { sidebar: 'any', sidebarGitHub: true, sidebarTask: true }, createTool: () => new TodoTool(), editOnCreate: true, toolbar: [todoToolbar] };
