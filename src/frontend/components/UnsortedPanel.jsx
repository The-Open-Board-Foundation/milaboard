import { ArrowUpRight } from 'lucide-react';
import { getAdaptiveColor, DEFAULT_BOARD_COLOR } from '../lib/colors.js';
import { getBoardIcon } from '../lib/boardOptions.js';
import { strokePointsString } from '../lib/strokes.js';

// "Unsorted" area: a pill at the top-right of the canvas that
// expands into a side panel. Items live here when they aren't placed on any
// board. Canvas drags drop onto whichever of the two is rendered (both carry
// id="unsorted-dropzone" for the pointer hit-test), and panel rows drag back
// out via native DnD ('application/unsorted-item').
export default function UnsortedPanel({
  isOpen,
  onOpen,
  onClose,
  items,
  childCounts,
  isDraggingOver,
  openBoard,
  theme
}) {
  const count = items.filter((item) => item.type !== 'arrow').length;

  if (!isOpen) {
    return (
      <button
        id="unsorted-dropzone"
        className={`absolute right-4 top-4 z-30 flex items-center gap-1.5 rounded-[3px] px-3 py-1.5 text-[12px] font-semibold shadow-sm transition-all ${isDraggingOver ? 'scale-105 ring-2 ring-white' : ''}`}
        style={{
          backgroundColor: 'var(--mila-board-unsorted-bg)',
          borderColor: 'var(--mila-board-unsorted-border)',
          borderWidth: 1,
          borderStyle: 'solid',
          color: 'var(--mila-board-unsorted-text)'
        }}
        onClick={onOpen}
        title="Unsorted — items not placed on any board"
      >
        <span className="font-bold" style={{ color: 'var(--mila-text-primary)' }}>{count}</span>
        <span>Unsorted</span>
      </button>
    );
  }

  const renderItemContent = (item) => {
    const type = item.type || 'note';
    const data = item.data || {};

    if (type === 'board' || type === 'shortcut') {
      const isShortcut = type === 'shortcut';
      const boardId = isShortcut ? data.targetBoardId : item.id;
      const itemCount = childCounts?.[boardId] ?? 0;
      const Icon = getBoardIcon(data.icon || 'pen');
      return (
        <div
          className="flex items-center gap-3 p-3 cursor-pointer select-none"
          onDoubleClick={(e) => { e.stopPropagation(); boardId && openBoard(boardId); }}
        >
          <span
            className="relative w-12 h-12 rounded-[10px] shrink-0 shadow-sm flex items-center justify-center"
            style={{ backgroundColor: data.color || DEFAULT_BOARD_COLOR }}
          >
            <span className="w-7 h-7 bg-white/18 rounded-[5px] flex items-center justify-center text-white/90">
              <Icon size={16} fill="currentColor" />
            </span>
            {isShortcut && (
              <span className="absolute -bottom-1 -left-1 w-4 h-4 rounded-full flex items-center justify-center shadow-sm" style={{ backgroundColor: 'rgba(0,0,0,0.55)' }}>
                <ArrowUpRight size={10} strokeWidth={2.5} className="text-white/90" />
              </span>
            )}
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-semibold truncate" style={{ color: 'var(--mila-column-title)' }}>{data.label || 'Board'}</span>
            <span className="block text-xs" style={{ color: 'var(--mila-board-node-count)' }}>{itemCount} {itemCount === 1 ? 'card' : 'cards'}</span>
          </span>
        </div>
      );
    }

    if (type === 'column') {
      const cards = data.cards || [];
      return (
        <div className="p-3 select-none">
          <span className="block text-sm font-semibold truncate" style={{ color: 'var(--mila-column-title)' }}>{data.title || 'New Column'}</span>
          <span className="block text-xs" style={{ color: 'var(--mila-column-subtitle)' }}>{cards.length} {cards.length === 1 ? 'card' : 'cards'}</span>
        </div>
      );
    }

    if (type === 'draw') {
      const w = data.originalWidth || data.width || 100;
      const h = data.originalHeight || data.height || 100;
      return (
        <div className="p-2 select-none">
          <svg className="w-full max-h-32 pointer-events-none" viewBox={`0 0 ${w} ${h}`} style={{ aspectRatio: `${w} / ${h}` }} preserveAspectRatio="xMidYMid meet">
            {(data.strokes || []).map((s) => (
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

    // Notes (and anything unrecognized) render as plain text
    return (
      <div className="text-sm whitespace-pre-wrap overflow-hidden p-3 select-none max-h-40" style={{ color: 'var(--mila-column-card-text)' }}>
        {data.text || <span style={{ color: 'var(--mila-card-placeholder)' }}>Empty note</span>}
      </div>
    );
  };

  const visibleItems = items.filter((item) => item.type !== 'arrow');

  return (
    <div
      id="unsorted-dropzone"
      className={`absolute inset-y-0 right-0 z-30 flex w-[300px] flex-col shadow-xl transition-all ${isDraggingOver ? 'ring-2 ring-inset ring-white' : ''}`}
      style={{
        backgroundColor: 'var(--mila-board-unsorted-bg)',
        boxShadow: 'inset 1px 0 0 var(--mila-board-unsorted-border), -8px 0 24px rgba(0,0,0,0.15)'
      }}
    >
      {/* Header */}
      <div className="relative flex h-[42px] shrink-0 items-center justify-center" style={{ boxShadow: '0 1px 0 var(--mila-board-unsorted-border)' }}>
        <span className="text-[14px] font-semibold select-none" style={{ color: 'var(--mila-text-primary)' }}>Unsorted</span>
        <button
          className="absolute right-3 text-[12px] hover:opacity-100 opacity-70"
          style={{ color: 'var(--mila-board-unsorted-text)' }}
          onClick={onClose}
        >
          Close
        </button>
      </div>

      {/* Item list / empty state */}
      {visibleItems.length === 0 ? (
        <div className="flex flex-1 items-center justify-center p-8">
          <p className="text-center text-[13px] leading-relaxed select-none" style={{ color: 'var(--mila-board-unsorted-text)' }}>
            A place to put things while you decide where they should go
          </p>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-2">
          {visibleItems.map((item) => (
            <div
              key={item.id}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData('application/unsorted-item', item.id);
                e.dataTransfer.effectAllowed = 'move';
              }}
              className="cursor-grab active:cursor-grabbing rounded-[3px] shadow-sm"
              style={{ backgroundColor: 'var(--mila-column-card-bg)', borderColor: 'var(--mila-column-card-border)', borderWidth: 1, borderStyle: 'solid' }}
              title="Drag onto the board to place"
            >
              {renderItemContent(item)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
