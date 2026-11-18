import { useCallback, useEffect, useRef } from 'react';

/** Keep the active board mounted until its current inline edit has finished. */
export function useEditorNavigationGuard({ finishActiveEditor, getScope, getFinishScope, onBlocked }: any) {
  const requestRef = useRef(0);

  useEffect(() => () => { requestRef.current += 1; }, []);

  const isCurrent = useCallback((ticket: any) => Boolean(ticket
    && ticket.requestId === requestRef.current
    && ticket.scope === getScope()), [getScope]);

  const prepare = useCallback(async () => {
    const ticket = { requestId: ++requestRef.current, scope: getScope() };
    try {
      const finished = await finishActiveEditor?.(getFinishScope?.());
      if (!isCurrent(ticket)) return null;
      if (finished === false) {
        onBlocked?.('Finish or save the current edit before leaving this board. Your draft is still open.');
        return null;
      }
      return ticket;
    } catch (error: any) {
      if (isCurrent(ticket)) onBlocked?.(error?.message || 'The current edit could not be saved. Your draft is still open.');
      return null;
    }
  }, [finishActiveEditor, getFinishScope, getScope, isCurrent, onBlocked]);

  const supersede = useCallback(() => { requestRef.current += 1; }, []);

  return { prepare, isCurrent, supersede };
}
