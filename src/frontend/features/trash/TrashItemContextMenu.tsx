import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ContextMenuDivider, ContextMenuRow, ContextMenuSurface } from '../../components/ContextMenuPrimitives';
import { focusContextMenu, handleContextMenuKeyDown } from '../../components/contextMenuKeyboard';
import { usePopupPosition } from '../../hooks/usePopupPosition';
import { Kbd } from '../../components/ContextMenuActionRows';
import type { TrashClipboardIntent, TrashClipboardSource } from './trashClipboardSource';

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
  clipboardEntry?: unknown;
  prepareClipboard?: (entry: unknown, signal: AbortSignal) => Promise<TrashClipboardSource | null>;
  stageClipboard?: (source: TrashClipboardSource, intent: TrashClipboardIntent) => boolean;
  onClose: () => void;
};

const deletedTimeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export default function TrashItemContextMenu({
  request, boardTitle, deletedBy, restoreBlockedReason, onRestore, clipboardEntry, prepareClipboard, stageClipboard, onClose
}: TrashItemMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [prepared, setPrepared] = useState<{ request: TrashItemMenuRequest; source: TrashClipboardSource } | null>(null);
  const source = prepared?.request === request && clipboardEntry ? prepared.source : null;
  const commandKey = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';
  useEffect(() => {
    if (!clipboardEntry || !prepareClipboard) return;
    const controller = new AbortController();
    void prepareClipboard(clipboardEntry, controller.signal).then(result => {
      if (result && !controller.signal.aborted) setPrepared({ request, source: result });
    }).catch(() => {});
    return () => controller.abort();
  }, [clipboardEntry, prepareClipboard, request]);

  const stage = (intent: TrashClipboardIntent) => {
    if (source && stageClipboard?.(source, intent)) onClose();
  };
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
      onKeyDown={event => {
        const key = event.key.toLowerCase();
        if (source && stageClipboard && !event.defaultPrevented && !event.nativeEvent.isComposing
            && event.nativeEvent.keyCode !== 229 && (event.ctrlKey || event.metaKey)
            && !event.altKey && !event.shiftKey && (key === 'x' || (key === 'c' && source.canCopy))) {
          event.preventDefault();
          event.stopPropagation();
          if (!event.repeat) stage(key === 'x' ? 'cut' : 'copy');
          return;
        }
        handleContextMenuKeyDown(event, menuRef.current, { onClose, onTab: onClose });
      }}>
      <ContextMenuRow disabled={!onRestore} onClick={onRestore} className="whitespace-nowrap">
        Restore to Original Location
      </ContextMenuRow>
      {source && stageClipboard && <>
        <ContextMenuDivider margin={4} />
        <ContextMenuRow onClick={() => stage('cut')}>
          Cut<span className="ml-auto flex gap-1"><Kbd>{commandKey}</Kbd><Kbd>X</Kbd></span>
        </ContextMenuRow>
        {source.canCopy && <ContextMenuRow onClick={() => stage('copy')}>
          Copy<span className="ml-auto flex gap-1"><Kbd>{commandKey}</Kbd><Kbd>C</Kbd></span>
        </ContextMenuRow>}
      </>}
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
