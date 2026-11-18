import { createId } from '../../../shared/id';
import { createTodoTask } from '../../../shared/domain/todoContent';
import { getDefaultItemDimensions } from '../../../shared/domain/itemGeometry';
import { BoardTool } from '../BoardTool';
import { TodoCard } from '../../features/todos/TodoCard';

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

  render(item: any, ctx: any) {
    return <TodoCard item={item} ctx={ctx} />;
  }
}
