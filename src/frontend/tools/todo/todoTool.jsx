import { useEffect, useRef, useState } from 'react';
import { Menu, Trash2 } from 'lucide-react';

import { createId } from '../../../shared/id.js';

import { BoardTool, LinkButton } from '../shared.jsx';

const TaskCheckbox = ({ checked, onChange }) => (
  <button
    type="button"
    aria-label={checked ? 'Mark task incomplete' : 'Mark task complete'}
    aria-pressed={checked}
    className={`w-4 h-4 shrink-0 rounded-[2px] border flex items-center justify-center transition-colors ${checked ? 'bg-[#8d9399] border-[#8d9399]' : 'border-[#d6d9dc] bg-transparent'}`}
    onPointerDown={(e) => e.stopPropagation()}
    onClick={(e) => { e.stopPropagation(); onChange(!checked); }}
  >
    {checked && (
      <svg width="11" height="9" viewBox="0 0 11 9" fill="none" aria-hidden="true">
        <path d="M1.5 4.5 4.2 7 9.5 1.5" stroke="#454a4f" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    )}
  </button>
);

const TodoCard = ({ item, ctx }) => {
  const { isSelected, isEditing, setEditing, isBeingDragged, isOverValidDropTarget, updateItemData, onLinkStart, onCardDragStart, readOnly } = ctx;
  const rootRef = useRef(null);
  const inputRefs = useRef(new Map());
  const [focusTaskId, setFocusTaskId] = useState(null);

  const tasks = item.data.tasks?.length
    ? item.data.tasks
    : [{ id: `${item.id}-task`, text: '', completed: false }];

  const save = (patch) => updateItemData(item.id, { ...item.data, ...patch });
  const saveTasks = (nextTasks, patch = {}) => save({ tasks: nextTasks, ...patch });

  useEffect(() => {
    // Drag-image previews render tools without board persistence callbacks.
    // Measuring those previews must not try to save into a real item.
    if (readOnly || !rootRef.current || !updateItemData) return;
    const height = rootRef.current.offsetHeight;
    if (Math.abs((item.data.height || 0) - height) > 1) save({ height });
  });

  useEffect(() => {
    if (!focusTaskId) return;
    const input = inputRefs.current.get(focusTaskId);
    if (input) {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
    setFocusTaskId(null);
  }, [focusTaskId, tasks.length]);

  // Newly placed cards enter writing mode immediately, just like the other
  // text-based tools. Existing lists keep their normal click/drag behavior.
  useEffect(() => {
    if (!isEditing) return;
    const firstTask = tasks[0];
    const input = firstTask && inputRefs.current.get(firstTask.id);
    if (input) {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
  }, [isEditing]);

  const updateTask = (taskId, patch) => {
    saveTasks(tasks.map((task) => task.id === taskId ? { ...task, ...patch } : task));
  };

  const addTaskAfter = (taskId) => {
    const newTask = { id: createId(), text: '', completed: false };
    const index = tasks.findIndex((task) => task.id === taskId);
    const nextTasks = [...tasks];
    nextTasks.splice(index + 1, 0, newTask);
    saveTasks(nextTasks);
    setFocusTaskId(newTask.id);
  };

  const removeTask = (taskId) => {
    if (tasks.length === 1) {
      saveTasks([{ ...tasks[0], text: '', completed: false }]);
      setFocusTaskId(tasks[0].id);
      return;
    }
    const index = tasks.findIndex((task) => task.id === taskId);
    const nextTasks = tasks.filter((task) => task.id !== taskId);
    saveTasks(nextTasks);
    setFocusTaskId(nextTasks[Math.max(0, index - 1)].id);
  };

  return (
    <div
      ref={rootRef}
      className={`relative transition-[border-color,box-shadow] ${isBeingDragged && isOverValidDropTarget ? 'border border-[var(--mila-card-border)] shadow-xl' : isSelected ? 'border-2 border-white shadow-lg' : 'border border-[var(--mila-card-border)] shadow-sm'}`}
      style={{ width: item.data.width || 340, minHeight: 70, backgroundColor: 'var(--mila-card-bg)' }}
    >
      {item.data.showTitle && (
        <input
          autoFocus={!readOnly}
          aria-label="Task list title"
          className="w-full bg-transparent outline-none px-[22px] pt-[18px] pb-1 text-sm font-semibold select-text"
          style={{ color: 'var(--mila-card-text)' }}
          value={item.data.title || ''}
          placeholder="List title"
          onChange={(e) => !readOnly && save({ title: e.target.value })}
          readOnly={readOnly}
          onPointerDown={(e) => e.stopPropagation()}
        />
      )}

      <div className={`${item.data.showTitle ? 'px-[22px] pb-[15px] pt-1' : 'px-[22px] py-[20px]'} flex flex-col gap-[7px]`}>
        {tasks.map((task) => (
          <div
            key={task.id}
            data-todo-task-id={task.id}
            data-todo-owner-id={item.id}
            className="group/task todo-task-row relative flex min-h-5 items-center gap-[10px] rounded-[2px] transition-all"
          >
            {readOnly ? <span className={`w-4 h-4 shrink-0 rounded-[2px] border flex items-center justify-center ${task.completed ? 'bg-[#8d9399] border-[#8d9399]' : 'border-[#d6d9dc]'}`} role="img" aria-label={task.completed ? 'Task complete' : 'Task incomplete'}>{task.completed && <span aria-hidden="true">✓</span>}</span> : <TaskCheckbox checked={Boolean(task.completed)} onChange={(completed) => updateTask(task.id, { completed })} />}
            <input
              ref={(node) => {
                if (node) inputRefs.current.set(task.id, node);
                else inputRefs.current.delete(task.id);
              }}
              aria-label="Task"
              className="min-w-0 flex-1 bg-transparent outline-none text-sm leading-5 select-text placeholder:text-[var(--mila-card-placeholder)]"
              style={{ color: task.completed || !task.text ? 'var(--mila-card-placeholder)' : 'var(--mila-card-text)' }}
              value={task.text}
              placeholder="Add a task..."
              onChange={(e) => updateTask(task.id, { text: e.target.value })}
              readOnly={readOnly}
              onPointerDown={(e) => e.stopPropagation()}
              onBlur={() => { if (isEditing) setEditing(false); }}
              onKeyDown={(e) => {
                if (readOnly) return;
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  if (task.text.trim()) addTaskAfter(task.id);
                } else if (e.key === 'Backspace' && !task.text && tasks.length > 1) {
                  e.preventDefault();
                  removeTask(task.id);
                }
              }}
            />
            {!readOnly && <div className="flex shrink-0 items-center gap-2 text-[#a7adb2] opacity-0 transition-opacity group-hover/task:opacity-100 group-focus-within/task:opacity-100">
              {task.completed && (
                <button
                  type="button"
                  aria-label="Delete task"
                  className="hover:text-white"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => { e.stopPropagation(); removeTask(task.id); }}
                >
                  <Trash2 size={15} strokeWidth={1.35} />
                </button>
              )}
              {tasks.length > 1 && (
                <span
                  role="button"
                  tabIndex={0}
                  aria-label="Drag to reorder task"
                  title="Drag to reorder"
                  style={{ touchAction: 'none' }}
                  className="cursor-grab active:cursor-grabbing hover:text-white"
                  onPointerDown={(e) => {
                    if (e.button !== 0) return;
                    e.preventDefault();
                    e.stopPropagation();
                    onCardDragStart?.(e, item, task);
                  }}
                >
                  <Menu size={15} strokeWidth={1.35} />
                </span>
              )}
            </div>}
          </div>
        ))}

        {!readOnly && tasks.length > 1 && !item.data.showTitle && !item.data.titlePromptDismissed && (
          <div className="mt-[12px] text-xs leading-4" style={{ color: 'var(--mila-card-placeholder)' }}>
            Add a title to this list?{' '}
            <button
              type="button"
              className="ml-1 underline underline-offset-2 hover:text-white"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => { e.stopPropagation(); save({ showTitle: true }); }}
            >Yes</button>{' '}
            <button
              type="button"
              className="ml-1 underline underline-offset-2 hover:text-white"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => { e.stopPropagation(); save({ titlePromptDismissed: true }); }}
            >No thanks</button>
          </div>
        )}
      </div>

      {isSelected && onLinkStart && !readOnly && !(isBeingDragged && isOverValidDropTarget) && <LinkButton onPointerDown={onLinkStart} item={item} />}
    </div>
  );
};

export class TodoTool extends BoardTool {
  constructor() {
    super('todo', 'To-do', null);
  }

  getInitialData() {
    return {
      tasks: [{ id: createId(), text: '', completed: false }],
      title: '',
      showTitle: false,
      titlePromptDismissed: false,
      width: 288,
      height: 72
    };
  }

  render(item, ctx) {
    return <TodoCard item={item} ctx={ctx} />;
  }
}
