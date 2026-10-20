import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BOARD_TEMPLATE_CATEGORIES, BOARD_TEMPLATES, createBoardTemplateItems } from './boardTemplates.js';

/**
 * Manage the empty-board template chooser for one loaded board visit.
 * The preview is local. Only apply() writes to the board.
 */
export function useBoardTemplates({
  actorKey,
  boardKey,
  stableBoardId,
  loadedBoardKey,
  boardLoaded,
  isHomeBoard,
  accessRole,
  boardTrashed,
  loadError,
  blockedByOverlay,
  isReadOnly,
  items,
  templateSuggestions,
  operationCoordinator,
  liveStateRef,
  setAllItems,
  onMessage
}) {
  const visitKey = actorKey && stableBoardId ? `${actorKey}\u0000${boardKey}\u0000${stableBoardId}` : null;
  const [visitState, setVisitState] = useState(() => ({ visitKey, evaluated: false, eligible: false, dismissed: false }));
  const [selectionState, setSelectionState] = useState(() => ({ visitKey, templateId: null }));
  const [exampleState, setExampleState] = useState(() => ({ visitKey, keep: false }));
  const [applyingState, setApplyingState] = useState(null);
  const [errorState, setErrorState] = useState({ visitKey, message: '' });
  const applyingRef = useRef(/** @type {symbol | null} */ (null));
  const currentVisitRef = useRef(visitKey);

  useEffect(() => {
    if (currentVisitRef.current === visitKey) return;
    currentVisitRef.current = visitKey;
    applyingRef.current = null;
    setVisitState({ visitKey, evaluated: false, eligible: false, dismissed: false });
    setSelectionState({ visitKey, templateId: null });
    setExampleState({ visitKey, keep: false });
    setApplyingState(null);
    setErrorState({ visitKey, message: '' });
  }, [visitKey]);

  const coordinatorBoard = operationCoordinator.getBoard(boardKey);
  const coordinatorItems = coordinatorBoard?.items;
  const emptyBoard = Array.isArray(items) && items.length === 0
    && Array.isArray(coordinatorItems) && coordinatorItems.length === 0;
  const canOffer = Boolean(
    visitKey
    && templateSuggestions !== false
    && boardLoaded
    && loadedBoardKey === boardKey
    && !isHomeBoard
    && !boardTrashed
    && !loadError
    && !isReadOnly
    && ['owner', 'editor'].includes(accessRole)
    && emptyBoard
    && operationCoordinator.status === 'saved'
    && !operationCoordinator.hasPending
  );
  useEffect(() => {
    if (!visitKey || visitState.visitKey !== visitKey || visitState.evaluated
        || !boardLoaded || loadedBoardKey !== boardKey || isReadOnly
        || !['owner', 'editor'].includes(accessRole)
        || operationCoordinator.status === 'saving' || operationCoordinator.hasPending) return;
    // Evaluate once on the first settled load. Deleting the last item later in
    // the visit must not open the chooser over the user's board.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setVisitState(current => current.visitKey === visitKey && !current.evaluated
      ? {
        ...current,
        evaluated: true,
        eligible: Boolean(!isHomeBoard && !boardTrashed && !loadError
          && Array.isArray(items) && items.length === 0
          && Array.isArray(coordinatorItems) && coordinatorItems.length === 0)
      }
      : current);
  }, [accessRole, boardKey, boardLoaded, boardTrashed, coordinatorItems, isHomeBoard, isReadOnly, items, loadedBoardKey, loadError, operationCoordinator.hasPending, operationCoordinator.status, visitKey, visitState.evaluated, visitState.visitKey]);
  const eligibleThisVisit = visitState.visitKey === visitKey && visitState.evaluated && visitState.eligible;
  useEffect(() => {
    if (!eligibleThisVisit || visitState.dismissed || !Array.isArray(items) || items.length === 0) return;
    // Close the chooser once content enters the board, including a remote edit.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setVisitState(current => current.visitKey === visitKey && current.eligible && !current.dismissed
      ? { ...current, dismissed: true }
      : current);
  }, [eligibleThisVisit, items, visitKey, visitState.dismissed]);
  const open = canOffer && eligibleThisVisit && !visitState.dismissed && !blockedByOverlay;
  const selectedTemplateId = selectionState.visitKey === visitKey ? selectionState.templateId : null;
  const keepExampleContent = exampleState.visitKey === visitKey && exampleState.keep;
  const applying = applyingState === visitKey;
  const error = errorState.visitKey === visitKey ? errorState.message : '';

  const previewItems = useMemo(() => selectedTemplateId
    ? createBoardTemplateItems(selectedTemplateId, { keepExampleContent })
    : null,
  [keepExampleContent, selectedTemplateId]);

  const close = useCallback(() => {
    if (!visitKey) return;
    setVisitState(current => current.visitKey === visitKey ? { ...current, dismissed: true } : current);
    setSelectionState({ visitKey, templateId: null });
    setErrorState({ visitKey, message: '' });
  }, [visitKey]);

  const selectTemplate = useCallback((templateId) => {
    if (templateId !== null && !BOARD_TEMPLATES.some(template => template.id === templateId)) return;
    setSelectionState({ visitKey, templateId });
    setErrorState({ visitKey, message: '' });
  }, [visitKey]);
  const setExampleContent = useCallback((keep) => {
    setExampleState({ visitKey, keep: keep === true });
  }, [visitKey]);

  const apply = useCallback(async () => {
    if (!selectedTemplateId || !visitKey || applyingRef.current !== null) return false;
    const live = liveStateRef.current;
    const expected = { actorKey, boardKey, stableBoardId, visitKey };
    const isCurrent = () => {
      const current = liveStateRef.current;
      return currentVisitRef.current === expected.visitKey
        && current?.actorIdentity === expected.actorKey
        && current?.boardKey === expected.boardKey
        && current?.stableBoardId === expected.stableBoardId
        && current?.loadedBoardKey === expected.boardKey
        && current?.boardLoaded === true
        && current?.templateSuggestions !== false
        && current?.isReadOnly === false
        && !current?.boardTrashed
        && ['owner', 'editor'].includes(current?.accessRole);
    };
    if (!live || !isCurrent() || !open || live.allItems?.length !== 0
        || operationCoordinator.status !== 'saved' || operationCoordinator.hasPending) {
      setErrorState({ visitKey, message: 'This board changed. Keep its current content and try again on an empty board.' });
      return false;
    }

    const applyToken = Symbol('template-apply');
    applyingRef.current = applyToken;
    setApplyingState(visitKey);
    setErrorState({ visitKey, message: '' });
    let applied = false;
    try {
      const createdItems = createBoardTemplateItems(selectedTemplateId, { keepExampleContent });
      setAllItems(previous => {
        if (!isCurrent() || !Array.isArray(previous) || previous.length !== 0) return previous;
        applied = true;
        return createdItems;
      });
      if (!applied) {
        close();
        onMessage?.('This board changed while the template was open. Its current content was kept.');
        return false;
      }

      close();
      // The coordinator turns this single complete-array update into one
      // atomic operations request. A failed save stays in recovery.
      await operationCoordinator.flush();
      if (!isCurrent()) return false;
      if (operationCoordinator.status !== 'saved' || operationCoordinator.hasPending) {
        onMessage?.(operationCoordinator.error || 'The template is on this board. Saving will retry when possible.');
      }
      return true;
    } catch (cause) {
      if (isCurrent()) {
        setErrorState({ visitKey, message: cause?.message || 'The template could not be applied.' });
      }
      return false;
    } finally {
      if (applyingRef.current === applyToken) {
        applyingRef.current = null;
        setApplyingState(current => current === visitKey ? null : current);
      }
    }
  }, [actorKey, boardKey, close, keepExampleContent, liveStateRef, onMessage, open, operationCoordinator, selectedTemplateId, setAllItems, stableBoardId, visitKey]);

  return {
    open,
    categories: BOARD_TEMPLATE_CATEGORIES,
    templates: BOARD_TEMPLATES,
    selectedTemplateId,
    selectTemplate,
    keepExampleContent,
    setKeepExampleContent: setExampleContent,
    previewItems: open ? previewItems : null,
    applying,
    error,
    close,
    apply
  };
}
