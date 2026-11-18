import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { uiPx } from '../../lib/uiScale';
import { getBoardPathForId, getSharedBoardPath } from '../../lib/routes';
import { getBoardIcon } from '../../lib/boardOptions';
import { DEFAULT_BOARD_COLOR, DEFAULT_BOARD_ICON } from '../../../shared/domain/containerContent';

const description = (count: any) => count === 1
  ? 'There is 1 synced copy of this card'
  : `There are ${count} synced copies of this card`;

export default function SyncedNoteLocationsPopup({ entry, onClose, onOpenBoard, sharedBoardMode, homeBoardId }: any) {
  const popupRef = useRef<any>(null);
  const [position, setPosition] = useState({ left: 0, top: 0, arrowLeft: 0, arrowSide: 'top', ready: false });

  useLayoutEffect(() => {
    const place = () => {
      const anchor = entry.anchor;
      const popup: any = popupRef.current;
      if (!anchor?.isConnected || !popup) {
        onClose();
        return;
      }
      const anchorRect = anchor.getBoundingClientRect();
      const popupRect = popup.getBoundingClientRect();
      const margin = 8;
      const left = Math.min(
        Math.max(margin, anchorRect.left + anchorRect.width / 2 - popupRect.width / 2),
        Math.max(margin, window.innerWidth - popupRect.width - margin)
      );
      const arrowHeight = 8;
      const arrowDistance = 10;
      const below = anchorRect.bottom + arrowHeight + arrowDistance;
      const showBelow = below + popupRect.height <= window.innerHeight - margin;
      const top = showBelow
        ? below
        : Math.max(margin, anchorRect.top - popupRect.height - arrowHeight - arrowDistance);
      const arrowLeft = Math.min(Math.max(8, anchorRect.left + anchorRect.width / 2 - left - 6.5), popupRect.width - 21);
      setPosition({ left, top, arrowLeft, arrowSide: showBelow ? 'top' : 'bottom', ready: true });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place);
    observer?.observe(entry.anchor);
    if (popupRef.current) observer?.observe(popupRef.current);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      observer?.disconnect();
    };
  }, [entry.anchor, entry.status, entry.locations, entry.hasInaccessibleCopies, onClose]);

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
      role="status"
      aria-live="polite"
      className="fixed z-[120] box-border"
      style={{
        left: position.left,
        top: position.top,
        width: uiPx(200),
        maxWidth: 'calc(100vw - 16px)',
        borderRadius: uiPx(6),
        backgroundColor: '#ffffff',
        color: '#323b4a',
        fontSize: uiPx(12),
        lineHeight: 1.4,
        boxShadow: '0 8px 22px -6px rgba(27, 37, 54, 0.12), 0 14px 32px -4px rgba(27, 37, 54, 0.14), 0 2px 20px 4px rgba(27, 37, 54, 0.06)',
        visibility: position.ready ? 'visible' : 'hidden',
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
      <span aria-hidden="true" className="pointer-events-none absolute" style={{
        left: position.arrowLeft,
        ...(position.arrowSide === 'top' ? { top: -8 } : { bottom: -8 }),
        width: 0,
        height: 0,
        borderLeft: '6.5px solid transparent',
        borderRight: '6.5px solid transparent',
        ...(position.arrowSide === 'top' ? { borderBottom: '8px solid #ffffff' } : { borderTop: '8px solid #ffffff' })
      }} />
      {multiBoard ? <>
        <div className="text-center" style={{ padding: `${uiPx(12)} ${uiPx(20)}` }}>{description(locations.length)}</div>
        <div className="overflow-y-auto" style={{ maxHeight: uiPx(350), overscrollBehavior: 'contain' }}>
          {otherBoards.map((location, index) => {
            const path = sharedBoardMode ? getSharedBoardPath(location.boardId)
              : getBoardPathForId(location.boardId, location.boardTitle, homeBoardId);
            const BoardIcon = getBoardIcon(location.boardIcon || DEFAULT_BOARD_ICON);
            return <a key={location.boardId} href={path}
              className="flex items-center justify-between border-0 border-b border-solid text-left no-underline"
              style={{ height: uiPx(37), padding: `${uiPx(10)} ${uiPx(8)} ${uiPx(10)} ${uiPx(12)}`, color: 'inherit', borderColor: '#e5e7eb', borderTop: index === 0 ? '1px solid #e5e7eb' : undefined, borderBottom: index === otherBoards.length - 1 ? 0 : undefined }}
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
      </> : text}
    </div>
  );
}
