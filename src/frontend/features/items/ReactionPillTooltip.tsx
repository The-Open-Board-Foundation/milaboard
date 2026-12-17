import { cloneElement, isValidElement, useCallback, useEffect, useId, useRef, useState } from 'react';
import { usePopupPosition } from '../../hooks/usePopupPosition';
import { createPortal } from 'react-dom';
import { useTaskAssigneeRoster } from '../../../cards/todo/useTaskAssigneeRoster';
import { formatReactionNames, getReactionTooltipParts } from './reactionTooltipText';

export default function ReactionPillTooltip({ userIds, count, actorId, children }: any) {
  const anchorRef = useRef<any>(null);
  const tooltipRef = useRef<any>(null);
  const timerRef = useRef<any>(null);
  const { people, loadRoster } = useTaskAssigneeRoster();
  const [visible, setVisible] = useState(false);
  const tooltipId = `reaction-tooltip-${useId().replaceAll(':', '')}`;
  const { names, suffix } = getReactionTooltipParts(userIds, people, actorId, count);
  useEffect(() => () => clearTimeout(timerRef.current), []);

  usePopupPosition({ open: visible, popupRef: tooltipRef, anchorRef, placement: 'bottom-center', gap: 7 });

  const show = useCallback(() => {
    if (!Array.isArray(userIds) || userIds.length === 0 || typeof document === 'undefined') return;
    void loadRoster();
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      setVisible(true);
    }, 300);
  }, [loadRoster, userIds]);

  const hide = useCallback(() => {
    clearTimeout(timerRef.current);
    setVisible(false);
  }, []);
  const hasUsers = Array.isArray(userIds) && userIds.length > 0;
  const describedChild = isValidElement(children) && hasUsers
    ? cloneElement(children as any, {
      'aria-describedby': [(children as any).props['aria-describedby'], tooltipId].filter(Boolean).join(' ')
    })
    : children;

  return (
    <span ref={anchorRef} className="inline-flex" onMouseEnter={show} onMouseLeave={hide}
      onFocus={show} onKeyDown={event => { if (visible && event.key === 'Escape') { event.stopPropagation(); hide(); } }} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) hide(); }}>
      {describedChild}
      {hasUsers && typeof document !== 'undefined' && createPortal(
        <span ref={tooltipRef} role="tooltip" className="pointer-events-none fixed z-popover max-w-[min(320px,var(--mila-popup-max-width,calc(100vw-16px)))] rounded-ui-md bg-n-900 px-4 py-2 text-xs leading-4 text-white shadow-lg"
          id={tooltipId}
          style={{ visibility: visible ? 'visible' : 'hidden' }}>
          <strong className="font-semibold">{formatReactionNames(names)}</strong>{' '}{suffix}
        </span>,
        document.body
      )}
    </span>
  );
}
