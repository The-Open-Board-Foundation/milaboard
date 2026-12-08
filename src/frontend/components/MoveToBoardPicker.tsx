import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Search } from 'lucide-react';
import { getBoardIcon } from '../lib/boardOptions';
import { DEFAULT_BOARD_COLOR } from '../../shared/domain/containerContent';
import { useWorkspaceSearch } from '../features/search/useWorkspaceSearch';
import { ContextMenuSurface } from './ContextMenuPrimitives';
import { usePopupPosition } from '../hooks/usePopupPosition';
import { ICON_SIZE, uiPx } from '../lib/uiScale';
import { EmptyState, Input, Row } from '@the-open-board-foundation/milaboard-design/react';

interface MoveToBoardPickerProps {
  x: number;
  y: number;
  actorKey: string;
  currentBoardId: string;
  onPick: (boardId: string) => void;
  onClose: () => void;
}

/** Board list with a search field. Only boards of the same owner are offered. */
export default function MoveToBoardPicker({ x, y, actorKey, currentBoardId, onPick, onClose }: MoveToBoardPickerProps) {
  const [query, setQuery] = useState('');
  const panelRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const { groups, loading } = useWorkspaceSearch({ actorKey, query, sort: 'viewed' });
  const boards = useMemo(() => groups.filter((group: any) => group.namespace !== 'shared'
    && group.boardId !== currentBoardId), [currentBoardId, groups]);
  usePopupPosition({ popupRef: panelRef, x, y });

  useEffect(() => { inputRef.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  return createPortal(
    <>
      <div className="fixed inset-0 z-panel" onPointerDown={onClose} onContextMenu={event => { event.preventDefault(); onClose(); }} />
      <ContextMenuSurface ref={panelRef} className="fixed z-float flex flex-col rounded-ui-2xl" aria-label="Move to board"
        style={{ width: uiPx(320), maxHeight: uiPx(420) }} onPointerDown={event => event.stopPropagation()}>
        <div className="relative shrink-0" style={{ padding: uiPx(8) }}>
          <Search size={ICON_SIZE.lg} aria-hidden="true" className="pointer-events-none absolute"
            style={{ left: uiPx(22), top: uiPx(18), color: 'var(--mila-topbar-icon)' }} />
          <Input ref={inputRef} value={query} onChange={event => setQuery(event.target.value)} placeholder="Search boards"
            aria-label="Search boards" className="w-full rounded-ui-lg bg-transparent text-ui-md outline-none"
            style={{ height: uiPx(40), padding: `0 ${uiPx(12)} 0 ${uiPx(42)}`, color: 'var(--mila-topbar-crumb)' }} />
        </div>
        <div role="listbox" aria-label="Boards" className="min-h-0 flex-1 overflow-y-auto" style={{ padding: `0 ${uiPx(8)} ${uiPx(8)}` }}>
          {boards.map((group: any) => {
            const BoardIcon = getBoardIcon(group.icon || 'pen');
            return (
              <Row key={group.boardId} type="button" role="option" aria-selected={false} onClick={() => onPick(group.boardId)}
                className="mila-context-menu-row flex w-full items-center rounded-ui-lg text-left" style={{ minHeight: uiPx(44), gap: uiPx(12), padding: `0 ${uiPx(6)}` }}>
                <span className="flex shrink-0 items-center justify-center text-white"
                  style={{ width: uiPx(32), height: uiPx(32), borderRadius: uiPx(7), backgroundColor: group.color || DEFAULT_BOARD_COLOR }}>
                  <BoardIcon size={ICON_SIZE.md} aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1 truncate text-ui-md" style={{ color: 'var(--mila-ctx-text)' }}>
                  {group.pathLabel || group.title || 'Board'}
                </span>
              </Row>
            );
          })}
          {!boards.length && (
            <EmptyState title={loading ? 'Loading boards' : 'No boards found'} className="text-ui-sm" />
          )}
        </div>
      </ContextMenuSurface>
    </>,
    document.body
  );
}
