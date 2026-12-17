import { usePopupPosition } from '../../frontend/hooks/usePopupPosition';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { ChevronRight } from 'lucide-react';
import { uiPx } from '../../frontend/lib/uiScale';
import { getBoardPathForId, getSharedBoardPath } from '../../frontend/lib/routes';
import { getBoardIcon } from '../../frontend/lib/boardOptions';
import { DEFAULT_BOARD_COLOR, DEFAULT_BOARD_ICON } from '../../shared/domain/containerContent';

const description = (count: any) => count === 1
  ? 'There is 1 synced copy of this card'
  : `There are ${count} synced copies of this card`;

export default function SyncedNoteLocationsPopup({ entry, onClose, onOpenBoard, sharedBoardMode, homeBoardId }: any) {
  const popupRef = useRef<any>(null);
  usePopupPosition({
    popupRef, anchorElement: entry.anchor, placement: 'bottom-center', gap: 18, arrow: true
  });

  useLayoutEffect(() => {
    if (!entry.anchor?.isConnected) onClose();
    else popupRef.current?.focus({ preventScroll: true });
  }, [entry.anchor, onClose]);

  useEffect(() => {
    const closeOutside = (event: any) => {
      if (popupRef.current?.contains(event.target) || entry.anchor?.contains(event.target)) return;
      onClose('outside');
    };
    const closeOnEscape = (event: any) => {
      if (event.key !== 'Escape' || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation?.();
      onClose('escape');
    };
    document.addEventListener('pointerdown', closeOutside, true);
    document.addEventListener('keydown', closeOnEscape, true);
    return () => {
      document.removeEventListener('pointerdown', closeOutside, true);
      document.removeEventListener('keydown', closeOnEscape, true);
    };
  }, [entry.anchor, onClose]);

  const locations = entry.locations || [];
  const otherBoards = [...new Map<any, any>(locations
    .filter((location: any) => location.boardId !== entry.boardId)
    .map((location: any) => [location.boardId, location])).values()];
  const visibleBoardCount = new Set<any>(locations.map((location: any) => location.boardId)).size;
  const privateOnly = entry.status === 'ready' && visibleBoardCount === 1 && entry.hasInaccessibleCopies;
  const removed = entry.status === 'ready' && locations.length === 1 && !entry.hasInaccessibleCopies;
  const currentBoardOnly = entry.status === 'ready' && visibleBoardCount === 1 && !privateOnly && !removed;
  const multiBoard = entry.status === 'ready' && visibleBoardCount > 1;
  const text = entry.status === 'loading'
    ? 'Loading synced copies…'
    : entry.status === 'error'
      ? 'Something went wrong while fetching synced cards'
      : privateOnly
        ? 'All other synced copies are on private boards'
        : removed
          ? 'All other synced cards have now been removed'
          : currentBoardOnly
            ? `${description(locations.length)} on the current board`
            : null;

  const openLocation = (event: any, location: any) => {
    event.preventDefault();
    event.stopPropagation();
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button === 1) {
      const path = sharedBoardMode ? getSharedBoardPath(location.boardId)
        : getBoardPathForId(location.boardId, location.boardTitle, homeBoardId);
      const target = window.open(path, '_blank', 'noopener,noreferrer');
      if (target) target.opener = null;
      onClose();
      return;
    }
    onClose();
    onOpenBoard?.(location.boardId);
  };

  return (
    <div
      id="synced-note-locations-popup"
      ref={popupRef}
      role="dialog"
      aria-label="Synced copies"
      tabIndex={-1}
      className="mila-synced-locations fixed z-menu box-border"
      style={{
        width: uiPx(200),
        maxWidth: 'var(--mila-popup-max-width, calc(100vw - 16px))',
        maxHeight: 'var(--mila-popup-max-height, calc(100vh - 16px))',
        borderRadius: uiPx(6),
        backgroundColor: 'var(--mila-white)',
        color: 'var(--mila-ink)',
        fontSize: uiPx(12),
        lineHeight: 1.4,
        boxShadow: 'var(--mila-ctx-shadow)',
        padding: multiBoard ? 0 : uiPx(12),
        minHeight: uiPx(35),
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        textAlign: 'center'
      }}
      onPointerDown={event => event.stopPropagation()}
      onClick={event => event.stopPropagation()}
      onDoubleClick={event => event.stopPropagation()}
      onKeyDown={event => event.stopPropagation()}
    >
      <span aria-hidden="true" className="mila-synced-locations-arrow pointer-events-none absolute" />
      {multiBoard ? <>
        <div className="text-center" style={{ padding: `${uiPx(12)} ${uiPx(20)}` }}>{description(locations.length)}</div>
        <div className="min-h-0 overflow-y-auto" style={{ maxHeight: uiPx(350), overscrollBehavior: 'contain' }}>
          {otherBoards.map((location, index) => {
            const path = sharedBoardMode ? getSharedBoardPath(location.boardId)
              : getBoardPathForId(location.boardId, location.boardTitle, homeBoardId);
            const BoardIcon = getBoardIcon(location.boardIcon || DEFAULT_BOARD_ICON);
            return <a key={location.boardId} href={path}
              className="flex items-center justify-between border-0 border-b border-solid text-left no-underline"
              style={{ height: uiPx(37), padding: `${uiPx(10)} ${uiPx(8)} ${uiPx(10)} ${uiPx(12)}`, color: 'inherit', borderColor: 'var(--mila-c-200)', borderTop: index === 0 ? '1px solid var(--mila-c-200)' : undefined, borderBottom: index === otherBoards.length - 1 ? 0 : undefined }}
              onClick={event => openLocation(event, location)}
              onAuxClick={event => { if (event.button === 1) openLocation(event, location); }}>
              <span className="flex min-w-0 items-center" style={{ gap: uiPx(10) }}>
                <span className="flex shrink-0 items-center justify-center rounded" style={{ width: uiPx(16), height: uiPx(16), borderRadius: uiPx(4), backgroundColor: location.boardColor || DEFAULT_BOARD_COLOR, color: '#000000b3' }}>
                  <BoardIcon size={uiPx(11)} fill="currentColor" aria-hidden="true" />
                </span>
                <span className="truncate font-semibold" style={{ color: 'inherit', fontSize: uiPx(12) }}>{location.boardTitle}</span>
              </span>
              <ChevronRight className="shrink-0" size={uiPx(16)} aria-hidden="true" />
            </a>;
          })}
        </div>
      </> : <span role="status">{text}</span>}
    </div>
  );
}
