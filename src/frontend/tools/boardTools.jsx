import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Link2, LayoutTemplate, Menu, Pen, Rows3, Trash2, Type } from 'lucide-react';
import { AutoResizingTextarea } from '../components/AutoResizingTextarea.jsx';
import { api } from '../lib/api.js';
import { createId } from '../../shared/id.js';
import { GRID_SIZE } from '../lib/grid.js';
import { getBoxIntersection } from '../lib/geometry.js';
import { getAdaptiveColor, DEFAULT_BOARD_COLOR } from '../lib/colors.js';
import { getBoardIcon } from '../lib/boardOptions.js';
import { strokePointsString } from '../lib/strokes.js';

// Small drag handle rendered in the bottom-right corner of resizable cards.
const ResizeGrabber = ({ cursorClass, onPointerDown }) => (
  <div
    className={`absolute bottom-0 right-0 w-6 h-6 ${cursorClass} flex items-end justify-end p-0 opacity-0 group-hover:opacity-40 hover:!opacity-100 transition-opacity duration-200 z-20 text-gray-400 dark:text-zinc-500 pointer-events-auto`}
    onPointerDown={onPointerDown}
  >
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
      <line x1="12" y1="0" x2="0" y2="12" />
      <line x1="12" y1="4" x2="4" y2="12" />
      <line x1="12" y1="8" x2="8" y2="12" />
    </svg>
  </div>
);

const LinkButton = ({ onPointerDown, item }) => {
  const [isHovered, setIsHovered] = useState(false);

  return (
    <div
      className="absolute top-0 right-0 -translate-y-1/2 translate-x-1/2 w-6 h-6 flex items-center justify-center z-30 cursor-crosshair pointer-events-auto"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onPointerDown={(e) => {
        e.stopPropagation();
        onPointerDown(e, item);
      }}
    >
      <div
        className={`rounded-full bg-white flex items-center justify-center shadow-md transition-all duration-150 ease-out select-none ${
          isHovered ? 'w-5 h-5 text-zinc-950' : 'w-2 h-2'
        }`}
      >
        {isHovered && (
          <ArrowUpRight size={13} strokeWidth={2.5} />
        )}
      </div>
    </div>
  );
};

export class BoardTool {
  constructor(type, name, icon) {
    this.type = type;
    this.name = name;
    this.icon = icon;
  }

  isDraggable = true;
  onClick(ctx) { }
  getInitialData() { return {}; }
  render(item, context) { return <div>Abstract</div>; }
  onDoubleClick(item, context) { }
  // Optional extra badge overlaid on a BoardNodeTool-style tile (see ShortcutTool).
  renderBadge(item, context) { return null; }
}

// Concrete Implementation: A Nested Board Node
class BoardNodeTool extends BoardTool {
  constructor() {
    super('board', 'Board', <LayoutTemplate size={20} />);
  }

  getInitialData() {
    return { color: DEFAULT_BOARD_COLOR, label: 'New Board', icon: 'pen', width: 120, height: 120 };
  }

  onDoubleClick(item, ctx) {
    ctx.openBoard(item.id);
  }

  render(item, ctx) {
    const { isSelected, isEditing, setEditing, updateItemData, onLinkStart } = ctx;
    const childCount = ctx.childCount ?? item.data.cards ?? 0;
    const Icon = getBoardIcon(item.data.icon || 'pen');

    return (
      <div
        className={`flex flex-col items-center justify-center transition-all duration-200 select-none ${isSelected ? 'scale-105' : ''}`}
        style={{ width: item.data.width, height: item.data.height }}
      >
        <div
          className={`w-[58px] h-[58px] rounded-[12px] flex items-center justify-center mb-2 transition-all relative ${isSelected ? 'border-2 border-white shadow-xl' : 'border-2 border-transparent shadow-sm'}`}
          style={{ backgroundColor: item.data.color }}
        >
          <div className="w-8 h-8 bg-white/18 rounded-[6px] flex items-center justify-center text-white/90">
            <Icon size={19} fill="currentColor" className="text-white/90" />
          </div>

          {this.renderBadge(item, ctx)}

          {isSelected && (
            <LinkButton onPointerDown={onLinkStart} item={item} />
          )}
        </div>
        {isEditing ? (
          <input
            autoFocus
            className="font-semibold text-sm text-center bg-transparent outline-none border-b border-white/40 w-[110px] select-text"
            style={{ color: 'var(--mila-board-node-label)' }}
            defaultValue={item.data.label || ''}
            onFocus={(e) => e.target.select()}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onBlur={(e) => {
              updateItemData(item.id, { ...item.data, label: e.target.value });
              setEditing(false);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                updateItemData(item.id, { ...item.data, label: e.currentTarget.value });
                setEditing(false);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setEditing(false);
              }
            }}
          />
        ) : (
          <h3 className="font-semibold text-sm whitespace-nowrap" style={{ color: 'var(--mila-board-node-label)' }}>{item.data.label}</h3>
        )}
        <p className="text-xs" style={{ color: 'var(--mila-board-node-count)' }}>{childCount} {childCount === 1 ? 'card' : 'cards'}</p>
      </div>
    );
  }
}

// Concrete Implementation: A Shortcut (alias pointing at another board)
// Reuses BoardNodeTool's render almost verbatim (same tile/label/count
// layout), but the child count is resolved from the *target* board and a
// small arrow badge marks the tile as a shortcut.
class ShortcutTool extends BoardNodeTool {
  constructor() {
    // Skip BoardNodeTool's constructor's own super() chain by calling BoardTool directly.
    super();
    this.type = 'shortcut';
    this.name = 'Shortcut';
  }

  getInitialData() {
    return { targetBoardId: null, label: 'Board', color: DEFAULT_BOARD_COLOR, icon: 'pen', width: 120, height: 120 };
  }

  onDoubleClick(item, ctx) {
    ctx.openBoard(item.data.targetBoardId);
  }

  // Overrides the childCount source (target board's count, not our own id)
  // before delegating to BoardNodeTool's render for the shared markup.
  render(item, ctx) {
    const childCount = ctx.childCounts?.[item.data.targetBoardId] ?? 0;
    return super.render(item, { ...ctx, childCount });
  }

  // Small circular arrow badge, bottom-left of the 58px tile (like an OS
  // shortcut overlay), marking this node as an alias rather than the board.
  renderBadge() {
    return (
      <div
        className="absolute -bottom-1 -left-1 w-5 h-5 rounded-full flex items-center justify-center shadow-sm"
        style={{ backgroundColor: 'rgba(0,0,0,0.55)' }}
      >
        <ArrowUpRight size={12} strokeWidth={2.5} className="text-white/90" />
      </div>
    );
  }
}

// Concrete Implementation: A Sticky Note
class NoteTool extends BoardTool {
  constructor() {
    super('note', 'Note', <Type size={20} />);
  }

  getInitialData() {
    return { text: '', width: 288, height: 96 };
  }

  onDoubleClick(item, ctx) {
    ctx.setEditing(true);
  }

  render(item, ctx) {
    const { isSelected, isEditing, setEditing, updateItemData, onResizeStart, onLinkStart } = ctx;

    return (
      <div
        className={`relative transition-all shadow-sm h-full ${isSelected ? 'border-2 border-white shadow-lg' : ''}`}
        style={{ width: item.data.width, minHeight: item.data.height, backgroundColor: 'var(--mila-card-bg)', borderColor: isSelected ? undefined : 'var(--mila-card-border)', borderWidth: isSelected ? undefined : 1, borderStyle: isSelected ? undefined : 'solid' }}
      >
        {isEditing ? (
          <AutoResizingTextarea
            value={item.data.text}
            onChange={(val) => updateItemData(item.id, { ...item.data, text: val })}
            onBlur={() => setEditing(false)}
          />
        ) : (
          <div className="w-full h-full text-sm whitespace-pre-wrap cursor-pointer overflow-hidden p-4 select-none" style={{ color: 'var(--mila-card-text)' }}>
            {item.data.text || <span style={{ color: 'var(--mila-card-placeholder)' }}>Start typing...</span>}
          </div>
        )}

        {isSelected && !isEditing && (
          <LinkButton onPointerDown={onLinkStart} item={item} />
        )}

        {/* Custom Resize Grabber */}
        {!isEditing && (
          <ResizeGrabber cursorClass="cursor-nwse-resize" onPointerDown={(e) => onResizeStart(e, item)} />
        )}
      </div>
    );
  }
}

const LinkPreview = ({ item, ctx }) => {
  const { isSelected, updateItemData, onResizeStart, onLinkStart } = ctx;
  const [isEditing, setIsEditing] = useState(!item.data.url);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const inputRef = useRef(null);

  const savePreview = async () => {
    const url = String(item.data.url || '').trim();
    if (!url) return;
    let parsed;
    try {
      parsed = new URL(url);
      if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('Only web links are supported.');
    } catch {
      setError('Enter a valid web address.');
      setIsEditing(true);
      return;
    }

    setError('');
    setIsLoading(true);
    try {
      const preview = await api.post('/api/link-preview', { url });
      updateItemData(item.id, {
        ...item.data,
        url,
        ...preview,
        previewFetchedAt: Date.now()
      });
      setIsEditing(false);
    } catch (requestError) {
      // A link remains useful even when its remote page does not expose metadata.
      updateItemData(item.id, { ...item.data, url, title: parsed.hostname, description: '', previewFetchedAt: Date.now() });
      setError(requestError.message || 'Could not load a preview.');
      setIsEditing(false);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isEditing) inputRef.current?.focus();
  }, [isEditing]);

  useEffect(() => {
    if (ctx.isEditing) setIsEditing(true);
  }, [ctx.isEditing]);

  const onUrlChange = (event) => {
    setError('');
    updateItemData(item.id, {
      ...item.data,
      url: event.target.value,
      title: '',
      description: '',
      image: '',
      siteName: ''
    });
  };

  if (isEditing || !item.data.url) {
    return (
      <div className={`relative flex items-center gap-3 border shadow-sm ${isSelected ? 'border-white shadow-lg' : ''}`} style={{ width: item.data.width, minHeight: item.data.height, backgroundColor: 'var(--mila-card-bg)', borderColor: isSelected ? undefined : 'var(--mila-card-border)' }}>
        <Link2 size={17} className="ml-4 shrink-0" style={{ color: 'var(--mila-card-placeholder)' }} />
        <input
          ref={inputRef}
          value={item.data.url || ''}
          placeholder="Paste a link..."
          aria-label="Link URL"
          className="min-w-0 flex-1 bg-transparent py-4 pr-4 text-sm outline-none select-text placeholder:text-[var(--mila-card-placeholder)]"
          style={{ color: 'var(--mila-card-text)' }}
          onChange={onUrlChange}
          onBlur={savePreview}
          onKeyDown={(event) => {
            if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); }
            if (event.key === 'Escape') { event.preventDefault(); setIsEditing(false); }
          }}
          onPointerDown={(event) => event.stopPropagation()}
        />
        {error && <span className="absolute left-4 top-full z-10 mt-1 text-xs text-red-400">{error}</span>}
      </div>
    );
  }

  const hostname = (() => { try { return new URL(item.data.url).hostname.replace(/^www\./, ''); } catch { return ''; } })();
  const siteName = item.data.siteName || hostname;
  return (
    <div className={`relative group overflow-hidden border shadow-sm ${isSelected ? 'border-white shadow-lg' : ''}`} style={{ width: item.data.width, minHeight: item.data.height, backgroundColor: 'var(--mila-card-bg)', borderColor: isSelected ? undefined : 'var(--mila-card-border)' }}>
      <a
        href={item.data.url}
        target="_blank"
        rel="noreferrer"
        className="block"
        // Let pointer-down bubble to the board so the card can be selected or
        // dragged. The browser still opens the URL only on a real click.
        onClick={(event) => event.stopPropagation()}
      >
        {item.data.image ? (
          <img src={item.data.image} alt="" className="block h-[148px] w-full object-cover bg-white" onError={(event) => { event.currentTarget.style.display = 'none'; }} />
        ) : (
          <div className="flex h-[92px] items-center justify-center bg-white text-4xl font-bold text-red-500"><Link2 size={42} /></div>
        )}
        <div className="px-4 py-3" style={{ backgroundColor: 'var(--mila-card-bg)' }}>
          <div className="mb-1 flex items-center gap-2 truncate text-[11px]" style={{ color: 'var(--mila-card-placeholder)' }}>
            {item.data.icon ? <img src={item.data.icon} alt="" className="h-3 w-3" /> : <Link2 size={12} />}
            <span className="truncate">{siteName}</span>
          </div>
          <div className="truncate text-sm font-semibold text-orange-400">{item.data.title || hostname}</div>
          {item.data.description && <p className="mt-2 line-clamp-3 text-xs leading-4" style={{ color: 'var(--mila-card-text)' }}>{item.data.description}</p>}
        </div>
      </a>
      {isLoading && <div className="absolute inset-0 flex items-center justify-center bg-black/20 text-xs text-white">Loading preview…</div>}
      {isSelected && <LinkButton onPointerDown={onLinkStart} item={item} />}
      {isSelected && <button type="button" className="absolute right-2 top-2 rounded bg-black/50 px-2 py-1 text-[11px] text-white opacity-0 transition-opacity group-hover:opacity-100" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); setIsEditing(true); }}>Edit</button>}
      {!isEditing && <ResizeGrabber cursorClass="cursor-nwse-resize" onPointerDown={(event) => onResizeStart(event, item)} />}
    </div>
  );
};

export class LinkTool extends BoardTool {
  constructor() { super('link', 'Link', <Link2 size={20} />); }

  getInitialData() {
    return { url: '', title: '', description: '', image: '', icon: '', siteName: '', width: 272, height: 96 };
  }

  onDoubleClick(item, ctx) { ctx.setEditing(true); }

  render(item, ctx) { return <LinkPreview item={item} ctx={ctx} />; }
}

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
  const { isSelected, isBeingDragged, isOverValidDropTarget, updateItemData, onLinkStart, onCardDragStart } = ctx;
  const rootRef = useRef(null);
  const inputRefs = useRef(new Map());
  const [focusTaskId, setFocusTaskId] = useState(null);

  const tasks = item.data.tasks?.length
    ? item.data.tasks
    : [{ id: `${item.id}-task`, text: '', completed: false }];

  const save = (patch) => updateItemData(item.id, { ...item.data, ...patch });
  const saveTasks = (nextTasks, patch = {}) => save({ tasks: nextTasks, ...patch });

  useEffect(() => {
    if (!rootRef.current) return;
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
          autoFocus
          aria-label="Task list title"
          className="w-full bg-transparent outline-none px-[22px] pt-[18px] pb-1 text-sm font-semibold select-text"
          style={{ color: 'var(--mila-card-text)' }}
          value={item.data.title || ''}
          placeholder="List title"
          onChange={(e) => save({ title: e.target.value })}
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
            <TaskCheckbox checked={Boolean(task.completed)} onChange={(completed) => updateTask(task.id, { completed })} />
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
              onPointerDown={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  if (task.text.trim()) addTaskAfter(task.id);
                } else if (e.key === 'Backspace' && !task.text && tasks.length > 1) {
                  e.preventDefault();
                  removeTask(task.id);
                }
              }}
            />
            <div className="flex shrink-0 items-center gap-2 text-[#a7adb2] opacity-0 transition-opacity group-hover/task:opacity-100 group-focus-within/task:opacity-100">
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
            </div>
          </div>
        ))}

        {tasks.length > 1 && !item.data.showTitle && !item.data.titlePromptDismissed && (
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

      {isSelected && !(isBeingDragged && isOverValidDropTarget) && <LinkButton onPointerDown={onLinkStart} item={item} />}
    </div>
  );
};

class TodoTool extends BoardTool {
  constructor() {
    super('todo', 'To-do', null);
  }

  getInitialData() {
    return {
      tasks: [{ id: createId(), text: '', completed: false }],
      title: '',
      showTitle: false,
      titlePromptDismissed: false,
      width: 340,
      height: 70
    };
  }

  render(item, ctx) {
    return <TodoCard item={item} ctx={ctx} />;
  }
}

const ColumnCard = ({ item, ctx }) => {
  const { isSelected, isEditing, isDropTarget, setEditing, updateItemData, onResizeStart, onLinkStart, onCardDragStart, openBoard, childCounts, theme } = ctx;
  const rootRef = useRef(null);
  const [editingCardId, setEditingCardId] = useState(null);
  const cards = item.data.cards || [];

  // Column height is content-driven; keep item.data.height in sync with the
  // rendered size so marquee selection, arrows and drop hit-tests stay accurate.
  useEffect(() => {
    if (!rootRef.current || !updateItemData) return;
    const measured = rootRef.current.offsetHeight;
    if (Math.abs((item.data.height || 0) - measured) > 1) {
      updateItemData(item.id, { ...item.data, height: measured });
    }
  });

  const updateCards = (nextCards) => updateItemData(item.id, { ...item.data, cards: nextCards });

  const renderCardContent = (card) => {
    const type = card.type || 'note';
    // Legacy cards stored plain text; normalize to the item-shaped format
    const data = card.data || { text: card.text || '' };

    if (type === 'board') {
      const count = childCounts?.[card.id] ?? 0;
      return (
        <div
          className="flex items-center gap-3 p-3 cursor-pointer select-none"
          onDoubleClick={(e) => { e.stopPropagation(); openBoard && openBoard(card.id); }}
        >
          <span
            className="w-14 h-14 rounded-xl shrink-0 shadow-sm"
            style={{ backgroundColor: data.color || DEFAULT_BOARD_COLOR }}
          />
          <span className="min-w-0">
            <span className="block text-base font-semibold truncate" style={{ color: 'var(--mila-column-title)' }}>{data.label || 'Board'}</span>
            <span className="block text-sm" style={{ color: 'var(--mila-board-node-count)' }}>{count} {count === 1 ? 'card' : 'cards'}</span>
          </span>
        </div>
      );
    }

    if (type === 'draw') {
      const w = data.originalWidth || data.width || 100;
      const h = data.originalHeight || data.height || 100;
      return (
        <div className="p-2 select-none">
          <svg className="w-full pointer-events-none" viewBox={`0 0 ${w} ${h}`} style={{ aspectRatio: `${w} / ${h}` }} preserveAspectRatio="xMidYMid meet">
            {(data.strokes || []).map(s => (
              <polyline
                key={s.id}
                points={strokePointsString(s)}
                fill="none"
                stroke={getAdaptiveColor(s.color, theme)}
                strokeWidth={s.size || 4}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ))}
          </svg>
        </div>
      );
    }

    // Notes (and anything unrecognized) render as editable text
    if (editingCardId === card.id) {
      return (
        <AutoResizingTextarea
          compact
          value={data.text || ''}
          onChange={(val) => updateCards(cards.map(c => c.id === card.id ? { id: c.id, type: 'note', data: { ...data, text: val } } : c))}
          onBlur={() => setEditingCardId(null)}
        />
      );
    }
    return (
      <div
        className="font-medium text-sm whitespace-pre-wrap cursor-pointer overflow-hidden p-3 select-none"
        style={{ color: 'var(--mila-column-card-text)' }}
        onDoubleClick={(e) => { e.stopPropagation(); setEditingCardId(card.id); }}
      >
        {data.text || <span className="font-normal" style={{ color: 'var(--mila-card-placeholder)' }}>Start typing...</span>}
      </div>
    );
  };

  return (
    <div
      ref={rootRef}
      className={`relative flex flex-col transition-all ${isSelected ? 'border-2 border-white shadow-lg' : ''}`}
      style={{ width: item.data.width, backgroundColor: 'var(--mila-column-bg)', boxShadow: `0 1px 2px var(--mila-column-shadow)`, borderColor: isSelected ? undefined : 'var(--mila-column-card-border)', borderWidth: isSelected ? undefined : 1, borderStyle: isSelected ? undefined : 'solid' }}
    >
      {/* Column Title */}
      <div className="px-3 pt-6 pb-4">
        {isEditing ? (
          <input
            autoFocus
            className="w-full bg-transparent outline-none text-[19px] font-bold select-text text-center"
            style={{ color: 'var(--mila-column-title)' }}
            value={item.data.title || ''}
            placeholder="Column title"
            onChange={(e) => updateItemData(item.id, { ...item.data, title: e.target.value })}
            onBlur={() => setEditing(false)}
            onKeyDown={(e) => { if (e.key === 'Enter') setEditing(false); }}
            onPointerDown={(e) => e.stopPropagation()}
          />
        ) : (
          <h3 className="text-[19px] font-bold truncate cursor-pointer select-none text-center" style={{ fontFamily: 'Georgia, serif', color: 'var(--mila-column-title)' }}>
            {item.data.title || <span style={{ color: 'var(--mila-column-title)' }}>New Column</span>}
          </h3>
        )}
        <p className="text-xs font-semibold text-center select-none mt-1" style={{ color: 'var(--mila-column-subtitle)' }}>
          {(() => {
            if (cards.length === 0) return '0 cards';
            const types = new Set(cards.map(c => c.type || 'note'));
            if (types.size === 1 && types.has('board')) {
              return `${cards.length} ${cards.length === 1 ? 'board' : 'boards'}`;
            }
            if (types.size === 1 && types.has('note')) {
              return `${cards.length} ${cards.length === 1 ? 'card' : 'cards'}`;
            }
            return `${cards.length} ${cards.length === 1 ? 'item' : 'items'}`;
          })()}
        </p>
      </div>

      {/* Stacked Cards — inner drop zone is always visible with a dark inset background */}
      <div className={`flex flex-col gap-[7px] p-[7px] mx-[7px] mb-[7px] transition-all ${isDropTarget ? 'ring-2 ring-white/50' : ''}`} style={{ backgroundColor: 'var(--mila-column-inner-bg)' }}>
        {cards.length === 0 && <div className="h-16 select-none" />}
        {cards.map(card => {
          const isBoard = card.type === 'board';
          return (
            <div
              key={card.id}
              className={`group/card relative cursor-grab active:cursor-grabbing transition-all ${
                isBoard
                  ? 'bg-transparent border-0 shadow-none'
                  : 'shadow-sm rounded-[2px]'
              }`}
              style={isBoard
                ? undefined
                : { backgroundColor: 'var(--mila-column-card-bg)', borderColor: 'var(--mila-column-card-border)', borderWidth: 1, borderStyle: 'solid', minHeight: (card.type || 'note') === 'note' ? card.data?.height : undefined }
              }
              onPointerDown={(e) => onCardDragStart && onCardDragStart(e, item, card)}
            >
              {renderCardContent(card)}
            </div>
          );
        })}
      </div>

      {isSelected && !isEditing && (
        <LinkButton onPointerDown={onLinkStart} item={item} />
      )}

      {/* Width Resize Grabber (height is content-driven) */}
      {!isEditing && (
        <ResizeGrabber cursorClass="cursor-ew-resize" onPointerDown={(e) => onResizeStart(e, item)} />
      )}
    </div>
  );
};

// Concrete Implementation: A Column (stacks cards vertically)
class ColumnTool extends BoardTool {
  constructor() {
    super('column', 'Column', <Rows3 size={20} />);
  }

  getInitialData() {
    return { title: 'New Column', cards: [], width: 288, height: 96 };
  }

  onDoubleClick(item, ctx) {
    ctx.setEditing(true);
  }

  render(item, ctx) {
    return <ColumnCard item={item} ctx={ctx} />;
  }
}

// Concrete Implementation: Vector Drawing
class DrawTool extends BoardTool {
  constructor() {
    super('draw', 'Draw', <Pen size={20} />);
  }

  isDraggable = false;

  onClick(ctx) {
    ctx.setDrawingMode({ tool: 'pen', itemId: null, strokes: [] });
  }

  getInitialData() {
    return { strokes: [], width: 100, height: 100, originalWidth: 100, originalHeight: 100 };
  }

  onDoubleClick(item, ctx) {
    const toolData = item.data;
    // Normalize coordinates back to world view for seamless editing scale
    const worldStrokes = toolData.strokes.map(s => ({
      ...s,
      points: s.points.map(p => ({
        x: item.x + p.x * (toolData.width / toolData.originalWidth),
        y: item.y + p.y * (toolData.height / toolData.originalHeight)
      }))
    }));
    ctx.setDrawingMode({ tool: 'pen', itemId: item.id, strokes: worldStrokes });
  }

  render(item, ctx) {
    const { isSelected, onResizeStart, drawingMode, onLinkStart, theme } = ctx;

    if (drawingMode && drawingMode.itemId === item.id) return null;

    const scaleX = item.data.width / item.data.originalWidth;
    const scaleY = item.data.height / item.data.originalHeight;

    return (
      <div
        className={`relative transition-all pointer-events-none ${isSelected ? 'border-2 border-white shadow-lg bg-blue-50/30 dark:bg-blue-950/20' : 'border-2 border-transparent'}`}
        style={{ width: item.data.width, height: item.data.height }}
      >
        <svg className="w-full h-full overflow-visible pointer-events-none" viewBox={`0 0 ${item.data.originalWidth} ${item.data.originalHeight}`} preserveAspectRatio="none">
          {item.data.strokes.map(s => (
            <polyline
              key={s.id}
              points={strokePointsString(s)}
              fill="none"
              stroke={getAdaptiveColor(s.color, theme)}
              strokeWidth={(s.size || 4) / Math.max(scaleX, scaleY)}
              strokeLinecap="round"
              strokeLinejoin="round"
              className="pointer-events-auto cursor-pointer"
            />
          ))}
        </svg>

        {isSelected && (
          <LinkButton onPointerDown={onLinkStart} item={item} />
        )}

        {!drawingMode && (
          <ResizeGrabber cursorClass="cursor-nwse-resize" onPointerDown={(e) => onResizeStart(e, item)} />
        )}
      </div>
    );
  }
}

// Concrete Implementation: Connection Arrow
class ArrowTool extends BoardTool {
  constructor() {
    super('arrow', 'Arrow', <ArrowUpRight size={20} />);
  }
  isDraggable = false;

  getInitialData() {
    return { startId: null, startPoint: null, endId: null, endPoint: null, cpOffset: { x: 0, y: 0 } };
  }

  render(item, ctx) {
    const { itemById, isSelected, onArrowCurveStart, onArrowAnchorStart, onArrowMoveStart, theme } = ctx;
    const startItem = itemById.get(item.data.startId);
    const endItem = itemById.get(item.data.endId);
    const startPoint = item.data.startPoint;
    const endPoint = item.data.endPoint;

    if ((!startItem && !startPoint) || (!endItem && !endPoint)) return null;

    const w1 = startItem?.data.width || GRID_SIZE * 5;
    const h1 = startItem?.data.height || GRID_SIZE * 5;
    const cx1 = startItem ? startItem.x + w1 / 2 : startPoint.x;
    const cy1 = startItem ? startItem.y + h1 / 2 : startPoint.y;

    const w2 = endItem?.data.width || GRID_SIZE * 5;
    const h2 = endItem?.data.height || GRID_SIZE * 5;
    const cx2 = endItem ? endItem.x + w2 / 2 : endPoint.x;
    const cy2 = endItem ? endItem.y + h2 / 2 : endPoint.y;

    const mx = (cx1 + cx2) / 2;
    const my = (cy1 + cy2) / 2;
    const cpx = mx + (item.data.cpOffset?.x || 0);
    const cpy = my + (item.data.cpOffset?.y || 0);

    const p1 = startItem ? getBoxIntersection(cx1, cy1, cpx, cpy, startItem.x, startItem.y, w1, h1, 6) : { x: cx1, y: cy1 };
    const p2 = endItem ? getBoxIntersection(cx2, cy2, cpx, cpy, endItem.x, endItem.y, w2, h2, 6) : { x: cx2, y: cy2 };
    const startHandle = { x: cx1, y: cy1 };
    const endHandle = { x: cx2, y: cy2 };
    const curveHandle = {
      x: (p1.x + 2 * cpx + p2.x) / 4,
      y: (p1.y + 2 * cpy + p2.y) / 4
    };
    const canMoveLine = !startItem && !endItem;

    // Offset relative to our wrapper bounds to prevent container clipping
    const ox = item.x;
    const oy = item.y;

    const pathD = `M ${p1.x - ox},${p1.y - oy} Q ${cpx - ox},${cpy - oy} ${p2.x - ox},${p2.y - oy}`;

    return (
      <div className="absolute top-0 left-0 overflow-visible pointer-events-none" style={{ width: 0, height: 0 }}>
        <svg className="overflow-visible pointer-events-none" style={{ position: 'absolute', top: 0, left: 0, width: 1, height: 1 }}>
          <defs>
            <marker id={`arrowhead-${item.id}`} markerWidth="10" markerHeight="7" refX="9" refY="3.5" orient="auto">
              <polygon points="0 0, 10 3.5, 0 7" fill="#a8a8a8" />
            </marker>
            <marker id={`arrowhead-sel-${item.id}`} markerWidth="10" markerHeight="7" refX="9" refY="3.5" orient="auto">
              <polygon points="0 0, 10 3.5, 0 7" fill="#3b82f6" />
            </marker>
          </defs>
          {/* Thicker invisible path for easy clicking */}
          <path
            d={pathD}
            fill="none"
            stroke="transparent"
            strokeWidth="20"
            className={`pointer-events-auto ${canMoveLine ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'}`}
            onPointerDown={canMoveLine ? (e) => onArrowMoveStart(e, item) : undefined}
          />
          <path
            d={pathD}
            fill="none"
            stroke={isSelected ? "#7aa2ff" : "#a8a8a8"}
            strokeWidth="2"
            markerEnd={`url(#arrowhead-${isSelected ? 'sel-' : ''}${item.id})`}
            className="pointer-events-none"
          />
          {!startItem && (
            <circle
              cx={p1.x - ox}
              cy={p1.y - oy}
              r="4"
              fill={isSelected ? "#7aa2ff" : "#a8a8a8"}
              className="pointer-events-none"
            />
          )}
          {!endItem && (
            <circle
              cx={p2.x - ox}
              cy={p2.y - oy}
              r="4"
              fill={isSelected ? "#7aa2ff" : "#a8a8a8"}
              className="pointer-events-none"
            />
          )}
        </svg>

        {isSelected && (
          <>
            <div
              className="absolute w-4 h-4 -translate-x-1/2 -translate-y-1/2 bg-white border-2 border-blue-500 rounded-full cursor-grab active:cursor-grabbing pointer-events-auto z-50 shadow-sm"
              style={{ left: startHandle.x - ox, top: startHandle.y - oy }}
              onPointerDown={(e) => onArrowAnchorStart(e, item, 'start')}
            />
            <div
              className="absolute w-4 h-4 -translate-x-1/2 -translate-y-1/2 bg-white border-2 border-blue-500 rounded-full cursor-grab active:cursor-grabbing pointer-events-auto z-50 shadow-sm"
              style={{ left: endHandle.x - ox, top: endHandle.y - oy }}
              onPointerDown={(e) => onArrowAnchorStart(e, item, 'end')}
            />
          </>
        )}

        {/* Curve Control Point */}
        {isSelected && (
          <div
            className="absolute w-3 h-3 bg-white border-2 border-blue-500 rounded-full cursor-grab active:cursor-grabbing pointer-events-auto z-50 shadow-sm"
            style={{ left: curveHandle.x - ox - 6, top: curveHandle.y - oy - 6 }}
            onPointerDown={(e) => onArrowCurveStart(e, item)}
          />
        )}
      </div>
    );
  }
}


export { BoardNodeTool, NoteTool, TodoTool, ColumnTool, DrawTool, ArrowTool, ShortcutTool };
