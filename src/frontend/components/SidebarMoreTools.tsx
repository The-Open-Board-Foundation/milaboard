import { useLayoutEffect, useRef, type DragEvent, type FocusEvent, type MouseEvent, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useAnchoredPopupPosition } from '../hooks/useAnchoredPopupPosition';
import type { ResponsiveToolbarEntry, ToolbarSize } from '../tools/responsiveToolbar';
import { ToolbarToolIcon } from './ToolbarTile';
import { getToolHint, getToolbarPickerTriggerProps } from './toolbarTileProps';

interface SidebarMoreToolsProps {
  items: ResponsiveToolbarEntry[];
  anchorRef: RefObject<HTMLButtonElement | null>;
  popupRef: RefObject<HTMLDivElement | null>;
  sidebarWidth: number;
  toolbarSize: ToolbarSize;
  disabled: boolean;
  activeActionId?: string;
  preserveDragType?: string | null;
  onClose: (restoreFocus?: boolean) => void;
  onBlur: (event: FocusEvent<HTMLDivElement>) => void;
  onPointerDown: () => void;
  onDragStart: (event: DragEvent<HTMLButtonElement>, type: string) => void;
  onDragEnd: () => void;
  onActivate: (item: ResponsiveToolbarEntry, event: MouseEvent<HTMLButtonElement>) => void;
}

export default function SidebarMoreTools({
  items, anchorRef, popupRef, sidebarWidth, toolbarSize, disabled, activeActionId,
  preserveDragType, onClose, onBlur, onPointerDown, onDragStart, onDragEnd, onActivate
}: SidebarMoreToolsProps) {
  const focusedTile = useRef<HTMLButtonElement | null>(null);
  useAnchoredPopupPosition(true, anchorRef, popupRef, 8, -88);
  useLayoutEffect(() => {
    popupRef.current?.querySelector<HTMLButtonElement>('button:enabled')?.focus({ preventScroll: true });
  }, [popupRef]);
  useLayoutEffect(() => {
    if (focusedTile.current && !focusedTile.current.isConnected && document.activeElement === document.body) {
      anchorRef.current?.focus({ preventScroll: true });
    }
  }, [anchorRef, items]);

  return createPortal(
    <div ref={popupRef} id="sidebar-more-toolbar" data-toolbar-size={toolbarSize}
      role="group" aria-label="More tools"
      className="mila-toolbar-more fixed z-bar overflow-y-auto overscroll-contain rounded-ui-md p-0"
      style={{
        left: sidebarWidth + 8, top: 8,
        width: `min(calc(260px * var(--mila-ui-scale)), calc(100dvw - ${sidebarWidth + 16}px), var(--mila-popup-max-width, 100dvw))`,
        maxHeight: 'var(--mila-popup-max-height, calc(100dvh - 16px))',
        backgroundColor: 'var(--mila-more-bg)', boxShadow: '0 14px 32px var(--mila-more-shadow)'
      }}
      onBlur={onBlur}
      onKeyDown={event => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          onClose(true);
          return;
        }
        const grid = event.currentTarget.querySelector<HTMLElement>('.mila-toolbar-more-grid');
        if (!grid || !event.key.startsWith('Arrow')) return;
        const buttons = [...grid.querySelectorAll<HTMLButtonElement>('button:enabled')];
        const focusedIndex = buttons.indexOf(document.activeElement as HTMLButtonElement);
        if (focusedIndex < 0) return;
        const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
        const offsets: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns };
        event.preventDefault();
        event.stopPropagation();
        buttons[focusedIndex + offsets[event.key]]?.focus();
      }}>
      <div className="mila-toolbar-more-grid">
        {items.map(item => {
          const canDrag = Boolean(item.draggable) && !disabled;
          const preserveDrag = item.draggable && item.type === preserveDragType;
          return <button key={item.id} type="button" title={getToolHint(item)}
            aria-description={canDrag ? 'Click to add or drag onto the board.' : undefined}
            draggable={canDrag || preserveDrag} disabled={disabled && !preserveDrag} aria-disabled={disabled}
            {...getToolbarPickerTriggerProps(item.action, activeActionId)}
            className={`mila-toolbar-more-item flex min-w-0 flex-col items-center text-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-edge-focus ${canDrag ? 'mila-toolbar-draggable cursor-grab active:cursor-grabbing' : ''} ${disabled ? 'cursor-not-allowed opacity-50' : ''}`}
            onFocus={event => { focusedTile.current = event.currentTarget; }}
            onPointerDown={onPointerDown}
            onDragStart={event => { if (canDrag) onDragStart(event, item.type); }}
            onDragEnd={onDragEnd}
            onClick={event => {
              event.stopPropagation();
              if (!disabled) onActivate(item, event);
            }}>
            <ToolbarToolIcon item={item} />
            <span className="mila-toolbar-label" style={{ color: 'var(--mila-more-tile-label)' }}>{item.label}</span>
          </button>;
        })}
      </div>
    </div>,
    document.body
  );
}
