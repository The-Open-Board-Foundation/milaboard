import { usePopupPosition } from '../../hooks/usePopupPosition';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUpRight, FileText, Loader2, Smartphone } from 'lucide-react';
import { clientToWorld } from '../canvas/interactions/geometry';
import { getNoteText } from '../../../shared/domain/noteContent';
import './quick-notes-panel.css';
import { ICON_SIZE } from '../../lib/uiScale';
import { Button } from '@the-open-board-foundation/milaboard-design/react';

const quickNotesEndOffset = (layoutWidth: number) => layoutWidth >= 700 ? 171 : 8;

const noteText = (item: any) => getNoteText({ content: item?.content }).trim() || 'Empty note';

function QuickNotesPanelItems({ items, loading, error, canTransfer, busyId, onRetry, onOpenCapture, onMoveToBoard, onStartDrag }: any) {
  if (loading && items.length === 0) return <p role="status" className="quick-notes-panel-state"><Loader2 size={ICON_SIZE.md} className="animate-spin" /> Loading Quick Notes…</p>;
  if (error && items.length === 0) return <div className="quick-notes-panel-state" role="alert"><span>{error}</span><Button type="button" onClick={onRetry}>Retry</Button></div>;
  if (items.length === 0) return <div className="quick-notes-panel-empty"><p>No Quick Notes yet.</p><Button type="button" onClick={onOpenCapture}>Capture a note</Button></div>;
  return <ul className="quick-notes-panel-list">{items.map((item: any) => <li key={item.id} className="quick-notes-panel-row">
    <div className="min-w-0 flex-1"><FileText size={ICON_SIZE.md} aria-hidden="true" /><span className="quick-notes-panel-note" title={noteText(item)}>{noteText(item)}</span></div>
    {canTransfer && <Button type="button" className="quick-notes-move" disabled={Boolean(busyId)} onClick={() => onMoveToBoard(item)} aria-label={`Move ${noteText(item)} to this board`} title="Move to board">
      {busyId === item.id ? <Loader2 size={ICON_SIZE.md} className="animate-spin" /> : <ArrowUpRight size={ICON_SIZE.md} />}
    </Button>}
    {canTransfer && <Button type="button" className="quick-notes-drag" disabled={Boolean(busyId)} aria-label={`Drag ${noteText(item)} to board`} title="Drag to board"
      onPointerDown={event => onStartDrag(item, event)} onClick={event => event.preventDefault()}>⋮⋮</Button>}
  </li>)}</ul>;
}

export default function QuickNotesPanel({
  isOpen, items = [], totalCount = 0, loading, error, hasMore, loadingMore,
  onRetry, onLoadMore, onOpenCapture, onTransfer, canTransfer, boardRef, transform, triggerRef, onClose
}: any) {
  const panelRef = useRef<any>(null);
  const dragRef = useRef<any>(null);
  usePopupPosition({
    open: isOpen, anchorRef: triggerRef, popupRef: panelRef, placement: 'bottom-end', gap: 14.75, scaleGap: true,
    stayBelowAnchor: true, viewportEndOffset: quickNotesEndOffset, y: 58.75
  });
  const [dragMessage, setDragMessage] = useState('');
  const [busyId, setBusyId] = useState(null);
  const busyRef = useRef(false);
  const [transferError, setTransferError] = useState('');

  const transfer = useCallback(async (item: any, point: any) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusyId(item.id);
    setTransferError('');
    try { await onTransfer?.(item, point); }
    catch (cause: any) { setTransferError(cause?.message || 'Quick Note could not be moved.'); }
    finally { busyRef.current = false; setBusyId(null); }
  }, [onTransfer]);

  useEffect(() => {
    if (!isOpen) return undefined;
    panelRef.current?.focus({ preventScroll: true });
    const close = (restoreFocus = false) => onClose?.({ restoreFocus });
    const onKeyDown = (event: any) => {
      if (event.key !== 'Escape' || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      close(true);
    };
    const onPointerDown = (event: any) => {
      if (panelRef.current?.contains(event.target) || triggerRef?.current?.contains(event.target)) return;
      close(false);
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [isOpen, onClose, triggerRef]);

  useEffect(() => {
    if (!isOpen) dragRef.current = null;
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onPointerMove = (event: any) => {
      const drag: any = dragRef.current;
      if (!drag || event.pointerId !== drag.pointerId) return;
      const distance = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
      if (distance > 6) drag.moved = true;
      if (drag.moved) setDragMessage(`Move “${drag.label}” onto the board`);
    };
    const onPointerUp = (event: any) => {
      const drag: any = dragRef.current;
      if (!drag || event.pointerId !== drag.pointerId) return;
      dragRef.current = null;
      setDragMessage('');
      if (!drag.moved) return;
      const surface = boardRef?.current;
      const rect = surface?.getBoundingClientRect();
      if (!surface || !rect || event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) return;
      const hit = document.elementFromPoint(event.clientX, event.clientY);
      if (!hit || !surface.contains(hit) || hit.closest('button,input,textarea,select,[contenteditable="true"],[role="dialog"],.mila-toolbar,.board-header')) return;
      const point = clientToWorld({ clientX: event.clientX, clientY: event.clientY }, rect, transform);
      void transfer(drag.item, point);
    };
    const onPointerCancel = (event: any) => {
      if (dragRef.current?.pointerId !== event.pointerId) return;
      dragRef.current = null;
      setDragMessage('');
    };
    window.addEventListener('pointermove', onPointerMove, true);
    window.addEventListener('pointerup', onPointerUp, true);
    window.addEventListener('pointercancel', onPointerCancel, true);
    return () => {
      window.removeEventListener('pointermove', onPointerMove, true);
      window.removeEventListener('pointerup', onPointerUp, true);
      window.removeEventListener('pointercancel', onPointerCancel, true);
    };
  }, [boardRef, isOpen, transform, transfer]);

  const moveToBoardCenter = (item: any) => {
    const rect = boardRef?.current?.getBoundingClientRect();
    if (!rect) return;
    const clientX = rect.left + rect.width / 2;
    const clientY = rect.top + rect.height / 2;
    void transfer(item, clientToWorld({ clientX, clientY }, rect, transform));
  };

  const startDrag = (item: any, event: any) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    dragRef.current = { item, label: noteText(item), pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, moved: false };
  };

  if (!isOpen) return null;
  return <>
    <section ref={panelRef} role="dialog" aria-label="Quick Notes" aria-modal="false" tabIndex={-1}
      className="quick-notes-panel fixed z-panel-top" style={{
        width: 'min(calc(385.5px * var(--mila-ui-scale)), var(--mila-popup-max-width, calc(100vw - 16px)))',
        height: 'min(calc(437.4px * var(--mila-ui-scale)), var(--mila-popup-max-height, calc(100dvh - 60px)))',
        color: 'var(--mila-text-primary)'
      }}>
      <header className="quick-notes-panel-header">
        <span className="flex min-w-0 items-center gap-2"><Smartphone size={ICON_SIZE.md} aria-hidden="true" /><span>From your phone</span></span>
        <Button type="button" onClick={onOpenCapture} className="quick-notes-capture-link">Open</Button>
      </header>
      <div className="quick-notes-panel-content">
        <QuickNotesPanelItems
          items={items}
          loading={loading}
          error={error}
          canTransfer={canTransfer}
          busyId={busyId}
          onRetry={onRetry}
          onOpenCapture={onOpenCapture}
          onMoveToBoard={moveToBoardCenter}
          onStartDrag={startDrag}
        />
        {hasMore && <Button type="button" className="quick-notes-load-more" disabled={loadingMore} onClick={onLoadMore}>{loadingMore ? 'Loading…' : 'Load more'}</Button>}
        {(transferError || dragMessage) && <p role={transferError ? 'alert' : 'status'} className="quick-notes-panel-message">{transferError || dragMessage}</p>}
        {items.length > 0 && <Button type="button" className="quick-notes-all" onClick={onOpenCapture}>Open Quick Notes <span>({totalCount})</span></Button>}
      </div>
    </section>
  </>;
}
