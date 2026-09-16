import { useEffect, useRef, useState } from 'react';
import { Rows3 } from 'lucide-react';

import { BoardTool, LinkButton, ResizeGrabber } from '../shared.jsx';

const ColumnCard = ({ item, ctx }) => {
  const { isSelected, isEditing, isDropTarget, setEditing, updateItemData, onResizeStart, onLinkStart, onCardDragStart, onShowCardContextMenu, setNestedSelection, readOnly } = ctx;
  const rootRef = useRef(null);
  const cardRefs = useRef(new Map());
  const [editingCardId, setEditingCardId] = useState(null);
  const cards = item.data.cards || [];

  useEffect(() => {
    if (editingCardId && !cards.some(card => card.id === editingCardId)) setEditingCardId(null);
  }, [cards, editingCardId]);

  // Column height is content-driven; keep item.data.height in sync with the
  // rendered size so marquee selection, arrows and drop hit-tests stay accurate.
  useEffect(() => {
    if (readOnly || !rootRef.current || !updateItemData) return;
    const measured = rootRef.current.offsetHeight;
    const shouldUpdate = item.data.milaboardSizingVersion === 1 && item.data.width === 338
      || Math.abs((item.data.height || 0) - measured) > 1;
    if (shouldUpdate) {
      updateItemData(item.id, (prevData) => {
        const shouldUndoWidthMigration = prevData.milaboardSizingVersion === 1 && prevData.width === 338;
        const { milaboardSizingVersion: _discardedSizingVersion, ...data } = prevData;
        return { ...data, width: shouldUndoWidthMigration ? 288 : prevData.width, height: measured };
      });
    }
  }, [item.data, item.id, readOnly, updateItemData]);

  const updateCards = (transformCards) => updateItemData(item.id, (prevData) => ({
    ...prevData,
    cards: transformCards(prevData.cards || [])
  }));

  const renderCardContent = (card) => {
    const type = card.type || 'note';

    // Column cards use the same tools as canvas items. The adapter keeps their
    // data in the column while giving each tool its normal editor and layout.
    const tool = ctx.toolRegistry?.[type] || ctx.toolRegistry?.note;
    if (!tool) return null;
    // Legacy cards stored plain text. Merge tool defaults before editing.
    const data = { ...tool.getInitialData(), ...(card.data || {}), ...(card.data ? {} : { text: card.text || '' }) };
    const borderWidth = isSelected ? 4 : 2;
    const availableWidth = Math.max(0, (item.data.width || 338) - borderWidth - 14);
    const cardWidth = data.width || availableWidth;
    const cardData = type === 'draw'
      ? { ...data, width: availableWidth, height: Math.max(1, Math.round((data.height || data.originalHeight || 100) * availableWidth / cardWidth)) }
      : { ...data, width: availableWidth };
    const cardItem = {
      ...card,
      type: tool.type,
      x: 0,
      y: 0,
      data: cardData
    };
    const cardContext = {
      ...ctx,
      isSelected: ctx.nestedSelection?.columnId === item.id && ctx.nestedSelection?.cardId === card.id,
      isEditing: editingCardId === card.id,
      isBeingDragged: false,
      isOverValidDropTarget: false,
      isDropTarget: false,
      isColumnCard: true,
      columnId: item.id,
      childCount: ctx.childCounts?.[card.id] ?? 0,
      drawingMode: ctx.drawingMode,
      setEditing: (editing) => { if (!readOnly) setEditingCardId(editing ? card.id : null); },
      updateItemData: readOnly ? () => {} : (_id, nextData) => updateCards((currentCards) => currentCards.map((current) => (
        current.id === card.id
          ? (() => {
            const persistedData = { ...nextData };
            if (current.data?.width == null) delete persistedData.width;
            else persistedData.width = current.data.width;
            return { ...current, type: card.type || type, data: persistedData };
          })()
          : current
      ))),
      onDelete: readOnly ? undefined : () => {
        setEditingCardId(null);
        setNestedSelection?.(null);
        updateCards((currentCards) => currentCards.filter((current) => current.id !== card.id));
      },
      onCardDragStart: readOnly ? undefined : (event, sourceItem, draggedPart) => sourceItem === item
        ? onCardDragStart?.(event, item, draggedPart)
        : onCardDragStart?.(event, item, sourceItem, draggedPart),
      onLinkStart: undefined,
      setDrawingMode: (mode) => {
        if (readOnly) return;
        if (!mode) return ctx.setDrawingMode?.(mode);
        const cardElement = cardRefs.current.get(card.id);
        const boardElement = ctx.boardRef?.current;
        if (!cardElement || !boardElement || !ctx.setDrawingMode) return;
        const cardRect = cardElement.getBoundingClientRect();
        const boardRect = boardElement.getBoundingClientRect();
        const scale = ctx.transform?.scale || 1;
        const origin = {
          x: (cardRect.left - boardRect.left - (ctx.transform?.x || 0)) / scale,
          y: (cardRect.top - boardRect.top - (ctx.transform?.y || 0)) / scale
        };
        ctx.setDrawingMode({ ...mode, columnId: item.id, itemId: card.id,
          strokes: (mode.strokes || []).map(stroke => ({
            ...stroke,
            points: stroke.points.map(point => ({ x: point.x + origin.x, y: point.y + origin.y }))
          })) });
      }
    };

    return (
      <div
        className="w-full"
        onDoubleClick={(event) => {
          event.stopPropagation();
          if (!readOnly || type === 'board' || type === 'shortcut') tool.onDoubleClick(cardItem, cardContext);
        }}
      >
        {tool.render(cardItem, cardContext)}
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
        {isEditing && !readOnly ? (
          <input
            autoFocus
            className="w-full bg-transparent outline-none text-[19px] font-bold select-text text-center"
            style={{ fontFamily: 'Georgia, serif', color: 'var(--mila-column-title)' }}
            value={item.data.title || ''}
            placeholder="Column title"
            onChange={(e) => {
              const title = e.target.value;
              updateItemData(item.id, (prevData) => ({ ...prevData, title }));
            }}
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
        {cards.map(card => (
          <div
            key={card.id}
            ref={(element) => {
              if (element) cardRefs.current.set(card.id, element);
              else cardRefs.current.delete(card.id);
            }}
            className={`group/card relative transition-all ${readOnly ? '' : 'cursor-grab active:cursor-grabbing'}`}
            onPointerDown={(e) => {
              setNestedSelection?.({ columnId: item.id, cardId: card.id });
              if (!readOnly) onCardDragStart && onCardDragStart(e, item, card);
            }}
            onContextMenu={(e) => onShowCardContextMenu?.(e, item, card)}
          >
            {renderCardContent(card)}
          </div>
        ))}
      </div>

      {isSelected && !isEditing && !readOnly && (
        <LinkButton onPointerDown={onLinkStart} item={item} />
      )}

      {/* Width Resize Grabber (height is content-driven) */}
      {!readOnly && !isEditing && (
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
