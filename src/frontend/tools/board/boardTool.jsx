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

// Concrete Implementation: A Nested Board Node
export class BoardNodeTool extends BoardTool {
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
export class ShortcutTool extends BoardNodeTool {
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


