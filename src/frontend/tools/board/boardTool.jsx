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
    return { color: DEFAULT_BOARD_COLOR, label: 'New Board', icon: 'pen', width: 98, height: 139 };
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
        className="flex flex-col items-center select-none"
        style={{ width: item.data.width || 98, minHeight: item.data.height || 139 }}
      >
        <div
          className={`relative flex h-[72px] w-[72px] shrink-0 items-center justify-center rounded-[4px] transition-[box-shadow,transform] duration-150 ${isSelected ? 'shadow-[0_0_0_2px_#fff,0_3px_10px_rgba(0,0,0,0.22)]' : 'shadow-sm'}`}
          style={{ backgroundColor: item.data.color || DEFAULT_BOARD_COLOR }}
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-[5px] bg-white/15 text-white/90">
            <Icon size={22} fill="currentColor" className="text-white/90" />
          </div>

          {this.renderBadge(item, ctx)}

          {isSelected && (
            <LinkButton onPointerDown={onLinkStart} item={item} />
          )}
        </div>
        <div className="mt-[10px] flex w-full min-w-0 flex-col items-center px-1">
          {isEditing ? (
            <input
              autoFocus
              className="w-full select-text border-b border-white/40 bg-transparent text-center text-sm font-semibold leading-[18px] outline-none"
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
            <h3 className="w-full truncate text-center text-sm font-semibold leading-[18px]" style={{ color: 'var(--mila-board-node-label)' }}>{item.data.label || 'New Board'}</h3>
          )}
          <p className="mt-[2px] text-center text-xs leading-4" style={{ color: 'var(--mila-board-node-count)' }}>{childCount} {childCount === 1 ? 'card' : 'cards'}</p>
        </div>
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
    return { targetBoardId: null, label: 'Board', color: DEFAULT_BOARD_COLOR, icon: 'pen', width: 98, height: 139 };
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
