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

// Concrete Implementation: A Sticky Note
export class NoteTool extends BoardTool {
  constructor() {
    super('note', 'Note', <Type size={20} />);
  }

  getInitialData() {
    // Loose cards start as a compact three-grid-row surface. The
    // textarea can still grow the card naturally once the user starts typing.
    return { text: '', width: 288, height: 72 };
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

