import { useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { RotateCcw } from 'lucide-react';
import { ContextMenuDivider, ContextMenuRow, ContextMenuSurface } from '../../components/ContextMenuPrimitives';
import { focusContextMenu, handleContextMenuKeyDown } from '../../components/contextMenuKeyboard';
import { usePopupPosition } from '../../hooks/usePopupPosition';
import { ICON_SIZE } from '../../lib/uiScale';

export const TRASH_ITEM_CONTEXT_MENU_ID = 'trash-item-context-menu';

export type TrashItemMenuRequest = {
  entryId: string;
  boardId: string;
  deletedAt: string | null;
  opener: HTMLElement;
  x: number;
  y: number;
  pointerOpened: boolean;
};

type TrashItemMenuProps = {
  request: TrashItemMenuRequest;
  boardTitle?: string;
  deletedBy?: string | null;
  restoreBlockedReason?: string;
  onRestore?: () => void;
  onClose: () => void;
};

const deletedTimeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export default function TrashItemContextMenu({
  request, boardTitle, deletedBy, restoreBlockedReason, onRestore, onClose
}: TrashItemMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  usePopupPosition({ popupRef: menuRef, placement: 'point', x: request.x + 6, y: request.y + 4 });

  useLayoutEffect(() => {
    const { opener, pointerOpened } = request;
    focusContextMenu(menuRef.current, pointerOpened);
    return () => {
      queueMicrotask(() => {
        if (opener.isConnected && opener.ownerDocument.activeElement === opener.ownerDocument.body
            && !opener.ownerDocument.getElementById(TRASH_ITEM_CONTEXT_MENU_ID)) {
          opener.focus({ preventScroll: true });
        }
      });
    };
  }, [request]);

  const date = request.deletedAt ? new Date(request.deletedAt) : null;
  const deletedAt = date && Number.isFinite(date.getTime()) ? date : null;
  return createPortal(
    <ContextMenuSurface ref={menuRef} id={TRASH_ITEM_CONTEXT_MENU_ID} className="fixed z-menu-top w-[228px]"
      aria-label="Trash item actions"
      onContextMenu={event => event.preventDefault()}
      onPointerDown={event => event.stopPropagation()}
      onKeyDown={event => handleContextMenuKeyDown(event, menuRef.current, { onClose, onTab: onClose })}>
      <ContextMenuRow disabled={!onRestore} onClick={onRestore}>
        <RotateCcw size={ICON_SIZE.md} aria-hidden="true" />
        Restore to Original Location
      </ContextMenuRow>
      {(boardTitle || deletedAt || deletedBy || restoreBlockedReason) && <>
        <ContextMenuDivider margin={4} />
        <div className="space-y-1 px-3 py-2 text-ui-xs leading-normal text-muted">
          {boardTitle && <div>From {boardTitle}</div>}
          {deletedAt && <div>Deleted <time dateTime={deletedAt.toISOString()}>{deletedTimeFormat.format(deletedAt)}</time></div>}
          {deletedBy && <div>Deleted by {deletedBy}</div>}
          {restoreBlockedReason && <div>{restoreBlockedReason}</div>}
        </div>
      </>}
    </ContextMenuSurface>,
    document.body
  );
}
