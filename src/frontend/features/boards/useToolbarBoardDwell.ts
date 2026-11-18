import { useCallback, useEffect, useRef, useState } from 'react';

const keyFor = target => [target.token, target.itemId, target.containerId || '', target.boardId, target.rawType].join('\u0000');

/** Keep a validated toolbar drag alive while one accepted Board target opens. */
export function useToolbarBoardDwell({ prepareTarget, navigate }) {
  const sessionRef = useRef(null);
  const callbacksRef = useRef({ prepareTarget, navigate });
  useEffect(() => { callbacksRef.current = { prepareTarget, navigate }; }, [navigate, prepareTarget]);
  const hasNavigatedRef = useRef(false);
  const [feedback, setFeedback] = useState(null);

  const cancel = useCallback(({ clearNavigationHistory = false } = {}) => {
    const session = sessionRef.current;
    if (session) {
      clearTimeout(session.delayTimer);
      clearTimeout(session.feedbackTimer);
      sessionRef.current = null;
    }
    setFeedback(null);
    if (clearNavigationHistory) hasNavigatedRef.current = false;
  }, []);

  const schedule = useCallback((target, acceptedPromise) => {
    const sessionKey = keyFor(target);
    if (sessionRef.current?.key === sessionKey) return;
    cancel();
    const session = { key: sessionKey, target, active: true, delayTimer: null, feedbackTimer: null };
    sessionRef.current = session;
    const delay = hasNavigatedRef.current || target.hasNavigated === true ? 400 : 700;
    session.delayTimer = setTimeout(async () => {
      try {
        if (sessionRef.current !== session || !session.active) return;
        if (!await acceptedPromise || sessionRef.current !== session || !session.active) {
          if (sessionRef.current === session) cancel();
          return;
        }
        const prepared = await callbacksRef.current.prepareTarget(target);
        if (sessionRef.current !== session || !session.active) return;
        if (!prepared || prepared.status !== 'eligible') {
          cancel();
          return;
        }
        setFeedback(target);
        session.feedbackTimer = setTimeout(async () => {
          if (sessionRef.current !== session || !session.active) return;
          try {
            const navigated = await callbacksRef.current.navigate(target, prepared,
              () => sessionRef.current === session && session.active);
            if (sessionRef.current !== session) return;
            if (navigated) hasNavigatedRef.current = true;
            sessionRef.current = null;
            setFeedback(null);
          } catch {
            if (sessionRef.current === session) cancel();
          }
        }, 300);
      } catch {
        if (sessionRef.current === session) cancel();
      }
    }, delay);
  }, [cancel]);

  useEffect(() => () => {
    const session = sessionRef.current;
    if (session) {
      clearTimeout(session.delayTimer);
      clearTimeout(session.feedbackTimer);
      sessionRef.current = null;
    }
  }, []);

  return { schedule, cancel, feedbackTarget: feedback, hasNavigatedRef };
}
