import { createId } from '../../../shared/id.js';
import { createTodoTask } from '../../../shared/domain/todoContent.js';
import { getDefaultItemDimensions } from '../../../shared/domain/itemGeometry.js';
import { BoardTool } from '../BoardTool.js';
import { TodoCard } from '../../features/todos/TodoCard.jsx';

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

  render(item, ctx) {
    return <TodoCard item={item} ctx={ctx} />;
  }
}
