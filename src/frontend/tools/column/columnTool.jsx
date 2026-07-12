import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Link2, LayoutTemplate, Menu, Pen, Rows3, Trash2, Type } from 'lucide-react';
import { AutoResizingTextarea } from '../../components/AutoResizingTextarea.jsx';
import { api } from '../../lib/api.js';
import { createId } from '../../../shared/id.js';
import { GRID_SIZE } from '../../lib/grid.js';
import { getBoxIntersection } from '../../lib/geometry.js';
import { getAdaptiveColor, DEFAULT_BOARD_COLOR } from '../../lib/colors.js';
import { getBoardIcon } from '../../lib/boardOptions.js';
import { strokePointsString } from '../../lib/strokes.js';
import { BoardTool, LinkButton, ResizeGrabber } from '../shared.jsx';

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
      const Icon = getBoardIcon(data.icon || 'pen');
      return (
        <div
          className="flex items-center gap-3 p-3 cursor-pointer select-none"
          onDoubleClick={(e) => { e.stopPropagation(); openBoard && openBoard(card.id); }}
        >
          <span
            className="w-14 h-14 rounded-xl shrink-0 shadow-sm flex items-center justify-center text-white/90"
            style={{ backgroundColor: data.color || DEFAULT_BOARD_COLOR }}
          >
            <Icon size={24} fill="currentColor" />
          </span>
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
export class ColumnTool extends BoardTool {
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


