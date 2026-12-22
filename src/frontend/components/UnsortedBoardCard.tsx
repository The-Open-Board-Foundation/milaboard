import SharedBoardBadges from './SharedBoardBadges';
import { isSharedBoardShortcut } from '../../shared/domain/sharedBoardShortcut';
import React, { useEffect, useRef, useState, type MouseEvent } from 'react';
import { ArrowUpRight } from 'lucide-react';

import { DEFAULT_BOARD_COLOR, DEFAULT_BOARD_ICON, DEFAULT_BOARD_TITLE, getBoardTitle, resolveBoardCoverImageUrl } from '../../shared/domain/containerContent';
import { EMPTY_CONTENT_COUNTS, formatContentCounts } from '../../shared/domain/contentCounts';
import { CARD_PICKUP_THRESHOLD } from '../features/canvas/interactions/constants';
import { getAvailableBoardReferenceId } from '../lib/boardReferences';
import { getBoardIcon } from '../lib/boardOptions';
import type { CardProps } from '../tools/cardConfiguration';

interface PointerState { id: number; x: number; y: number; dragged: boolean }

export default function UnsortedBoardCard({ item, ctx }: CardProps) {
  const renderBoardIcon = () => (
    <span
      className="relative flex h-[60px] w-[60px] shrink-0 items-center justify-center rounded-board shadow-sm"
      style={{ backgroundColor: data.color || DEFAULT_BOARD_COLOR }}
    >
      {showCover ? (
        <img
          src={coverUrl!}
          alt=""
          draggable={false}
          referrerPolicy="no-referrer"
          className="h-full w-full rounded-board object-cover"
          onError={() => setFailedCoverUrl(coverUrl)}
        />
      ) : (
        <span className="mila-board-reference-symbol flex h-9 w-9 items-center justify-center rounded-ui-md bg-white/15 text-white/90">
          {React.createElement(Icon, { size: 22, fill: 'currentColor', className: 'text-white/90', style: { color: /^#[0-9a-f]{6}$/i.test(data.secondaryColor || '') ? data.secondaryColor : undefined } })}
        </span>
      )}
      {isSharedBoardShortcut(item) ? <SharedBoardBadges /> : isShortcut && (
        <span className="absolute -bottom-1 -left-1 flex h-4 w-4 items-center justify-center rounded-full shadow-sm" style={{ backgroundColor: 'color-mix(in srgb, var(--mila-black) 55%, transparent)' }}>
          <ArrowUpRight size={10} strokeWidth={2.5} className="text-white/90" />
        </span>
      )}
    </span>
  );
  const renderBoardDetails = () => (
    <span className="mila-board-node-column-details flex min-w-0 flex-1 flex-col items-start justify-center" style={{ marginLeft: 10 }}>
      <span className="mila-board-node-column-title whitespace-pre-wrap text-ui-lg font-semibold text-left" style={{ color: 'var(--mila-column-title)', wordBreak: 'break-word' }}>{label}</span>
      {boardId && Boolean((itemCount as { isTemplate?: boolean })?.isTemplate) ? (
        <span
          className="mt-1 inline-block rounded px-1.5 py-0.5 text-ui-2xs font-semibold uppercase tracking-wider leading-none"
          style={{
            backgroundColor: 'color-mix(in srgb, var(--mila-board-node-count) 18%, transparent)',
            color: 'var(--mila-board-node-count)'
          }}
        >Template</span>
      ) : (
        <span className="mila-board-node-column-count break-words text-xs leading-[12px]" style={{ color: 'var(--mila-board-node-count)' }}>
          {data.remoteUrl ? data.remoteOrigin || 'Shared board' : boardId ? formatContentCounts(itemCount) : 'Board unavailable'}
        </span>
      )}
    </span>
  );

  const { childCounts, openBoard, onBoardReferenceGesture, readOnly, presentationActive, onFocusPresentationItem, isToolbarDropTarget = false } = ctx;
  const rowRef = useRef<HTMLButtonElement | null>(null);
  const pointerRef = useRef<PointerState | null>(null);
  const ignoreClickRef = useRef(false);
  const boardId = getAvailableBoardReferenceId(item, childCounts);
  const isShortcut = item.type === 'shortcut';
  const data = item.data || {};
  const label = getBoardTitle(data.label || DEFAULT_BOARD_TITLE);
  const itemCount = (typeof boardId === 'string' ? childCounts?.[isSharedBoardShortcut(item) ? data.targetBoardId : boardId] : undefined) ?? EMPTY_CONTENT_COUNTS;
  const Icon = getBoardIcon(data.icon || DEFAULT_BOARD_ICON);
  const coverUrl = resolveBoardCoverImageUrl(data, ctx.attachmentBasePath);
  const [failedCoverUrl, setFailedCoverUrl] = useState<string | null>(null);
  const showCover = Boolean(coverUrl && failedCoverUrl !== coverUrl);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || !rowRef.current?.contains(event.target)) return;
      pointerRef.current = null;
      ignoreClickRef.current = false;
      if (event.button !== 0 || !boardId || event.ctrlKey || event.metaKey) return;
      pointerRef.current = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        dragged: false
      };
    };
    const onPointerMove = (event: PointerEvent) => {
      const pointer = pointerRef.current;
      if (!pointer || pointer.id !== event.pointerId || pointer.dragged) return;
      const distance = Math.abs(event.clientX - pointer.x) + Math.abs(event.clientY - pointer.y);
      if (distance >= CARD_PICKUP_THRESHOLD) {
        pointer.dragged = true;
        ignoreClickRef.current = true;
      }
    };
    const onPointerEnd = (event: PointerEvent) => {
      const pointer = pointerRef.current;
      if (!pointer || pointer.id !== event.pointerId) return;
      pointerRef.current = null;
    };

    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('pointermove', onPointerMove, true);
    window.addEventListener('pointerup', onPointerEnd, true);
    window.addEventListener('pointercancel', onPointerEnd, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('pointermove', onPointerMove, true);
      window.removeEventListener('pointerup', onPointerEnd, true);
      window.removeEventListener('pointercancel', onPointerEnd, true);
    };
  }, [boardId]);

  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (event.detail === 0) ignoreClickRef.current = false;
    if (event.detail > 0 && ignoreClickRef.current) {
      event.preventDefault();
      event.stopPropagation();
      ignoreClickRef.current = false;
      return;
    }
    if (onBoardReferenceGesture?.(item, event, 'click')) return;
    if (event.detail > 0 && event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    event.stopPropagation();
    if (presentationActive) onFocusPresentationItem?.(item, null, event);
    else if (boardId) openBoard?.(boardId);
  };

  const handleDoubleClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (onBoardReferenceGesture?.(item, event, 'doubleClick')) return;
    if (presentationActive && boardId) {
      event.stopPropagation();
      openBoard?.(boardId);
    }
  };

  return (
    <button
      ref={rowRef}
      type="button"
      data-board-reference-item
      data-unsorted-board-reference
      data-toolbar-board-drop-target={isToolbarDropTarget ? 'true' : undefined}
      aria-label={boardId ? `Open ${label}` : 'Board is not available'}
      disabled={!boardId}
      className={`mila-board-node-column-card box-border flex w-full min-w-0 flex-row items-stretch text-left select-none disabled:cursor-not-allowed disabled:opacity-60 ${readOnly ? 'cursor-default' : 'cursor-grab active:cursor-grabbing'}`}
      onPointerDown={event => event.stopPropagation()}
      onClick={handleClick}
      onDoubleClick={handleDoubleClick}
    >
      {renderBoardIcon()}
      {renderBoardDetails()}
    </button>
  );
}
