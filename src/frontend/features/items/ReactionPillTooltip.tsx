import { cloneElement, isValidElement, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTaskAssigneeRoster } from '../todos/useTaskAssigneeRoster';
import { formatReactionNames, getReactionTooltipParts } from './reactionTooltipText';

export default function ReactionPillTooltip({ userIds, count, actorId, children }: any) {
  const anchorRef = useRef<any>(null);
  const tooltipRef = useRef<any>(null);
  const timerRef = useRef<any>(null);
  const { people, loadRoster } = useTaskAssigneeRoster();
  const [visible, setVisible] = useState(false);
  const [position, setPosition] = useState<any>(null);
  const tooltipId = `reaction-tooltip-${useId().replaceAll(':', '')}`;
  const { names, suffix } = getReactionTooltipParts(userIds, people, actorId, count);
  const text = `${formatReactionNames(names)} ${suffix}`;
  useEffect(() => () => clearTimeout(timerRef.current), []);

  const updatePosition = useCallback(() => {
    const rect = anchorRef.current?.getBoundingClientRect();
    if (!rect) return;
    const tooltipRect = tooltipRef.current?.getBoundingClientRect();
    if (!tooltipRect) return;
    const width = tooltipRect.width;
    const center = rect.left + rect.width / 2;
    const above = rect.bottom + tooltipRect.height + 7 > window.innerHeight;
    setPosition({
      left: Math.max(8 + width / 2, Math.min(window.innerWidth - 8 - width / 2, center)),
      top: above ? rect.top - 7 : rect.bottom + 7,
      above
    });
  }, []);

  useLayoutEffect(() => {
    if (visible) updatePosition();
  }, [text, updatePosition, visible]);

  const show = useCallback(() => {
    if (!Array.isArray(userIds) || userIds.length === 0 || typeof document === 'undefined') return;
    void loadRoster();
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      setPosition(null);
      setVisible(true);
    }, 300);
  }, [loadRoster, userIds]);

  const hide = useCallback(() => {
    clearTimeout(timerRef.current);
    setVisible(false);
  }, []);
  useEffect(() => {
    if (!visible) return undefined;
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [updatePosition, visible]);

  const hasUsers = Array.isArray(userIds) && userIds.length > 0;
  const describedChild = isValidElement(children) && hasUsers
    ? cloneElement(children as any, {
      'aria-describedby': [(children as any).props['aria-describedby'], tooltipId].filter(Boolean).join(' ')
    })
    : children;

  return (
    <span ref={anchorRef} className="inline-flex" onMouseEnter={show} onMouseLeave={hide}
      onFocus={show} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) hide(); }}>
      {describedChild}
      {hasUsers && typeof document !== 'undefined' && createPortal(
        <span ref={tooltipRef} role="tooltip" className="pointer-events-none fixed z-popover max-w-[min(320px,calc(100vw-16px))] rounded-ui-md bg-n-900 px-4 py-2 text-xs leading-4 text-white shadow-lg"
          id={tooltipId}
          style={{ left: position?.left ?? 0, top: position?.top ?? 0,
            transform: position?.above ? 'translate(-50%, -100%)' : 'translateX(-50%)',
            visibility: visible && position ? 'visible' : 'hidden' }}>
          <strong className="font-semibold">{formatReactionNames(names)}</strong>{' '}{suffix}
        </span>,
        document.body
      )}
    </span>
  );
}
