import { useEffect, useRef, useState } from 'react';
import { Rows3 } from 'lucide-react';
import { AutoResizingTextarea } from '../../components/AutoResizingTextarea.jsx';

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
    const shouldUndoWidthMigration = item.data.milaboardSizingVersion === 1 && item.data.width === 338;
    if (shouldUndoWidthMigration || Math.abs((item.data.height || 0) - measured) > 1) {
      const { milaboardSizingVersion: _discardedSizingVersion, ...data } = item.data;
      updateItemData(item.id, { ...data, width: shouldUndoWidthMigration ? 288 : item.data.width, height: measured });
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
        className="cursor-pointer overflow-hidden flex items-center px-6 select-none"
        style={{ color: 'var(--mila-card-text)', minHeight: Math.max(24, (data.height || 68) - 2) }}
        onDoubleClick={(e) => { e.stopPropagation(); setEditingCardId(card.id); }}
      >
        <div
          className="w-full min-h-[24px] text-sm whitespace-pre-wrap break-words"
          style={{ lineHeight: '24px' }}
        >
          {data.text || <span className="font-normal" style={{ color: 'var(--mila-card-placeholder)' }}>Start typing...</span>}
        </div>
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
      <div className="h-[78px] px-3 flex flex-col items-center justify-center">
        {isEditing ? (
          <input
            autoFocus
            className="w-full bg-transparent outline-none text-[19px] font-bold select-text text-center"
            style={{ fontFamily: 'Georgia, serif', color: 'var(--mila-column-title)' }}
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

      {/* Stacked cards: empty state uses an 8px inset and 72px well. */}
      <div
        className={`ListContainer flex flex-col mx-[7px] mb-[7px] transition-all ${cards.length === 0 ? 'is-empty relative h-[72px]' : 'gap-[7px]'} ${isDropTarget ? 'ring-2 ring-white/50' : ''}`}
        style={{ backgroundColor: cards.length === 0 ? 'var(--mila-column-inner-bg)' : 'transparent' }}
        data-long-press-delay="500"
        data-allow-double-click-creates="true"
      >
        {cards.length === 0 && (
          <>
            <div className="AttachedCommentsDropTarget pointer-events-none" />
            <div className="EmptyListPlaceholder absolute inset-0 pointer-events-none select-none" data-allow-double-click-creates="true">
              <div className="default-placeholder h-full">
                <div className="background h-full" />
              </div>
            </div>
          </>
        )}
        {cards.map(card => {
          const isBoard = card.type === 'board';
          const isNote = (card.type || 'note') === 'note';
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
                : {
                  backgroundColor: isNote ? 'var(--mila-card-bg)' : 'var(--mila-column-card-bg)',
                  borderColor: isNote ? 'var(--mila-card-border)' : 'var(--mila-column-card-border)',
                  borderWidth: 1,
                  borderStyle: 'solid',
                  // Nested notes stretch with the authoritative column width.
                  minHeight: isNote ? card.data?.height : undefined
                }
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
    return { title: 'New Column', cards: [], width: 338, height: 158 };
  }

  onDoubleClick(item, ctx) {
    ctx.setEditing(true);
  }

  render(item, ctx) {
    return <ColumnCard item={item} ctx={ctx} />;
  }
}
