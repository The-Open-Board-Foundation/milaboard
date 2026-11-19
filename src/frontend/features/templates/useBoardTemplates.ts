import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BOARD_TEMPLATE_CATEGORIES, BOARD_TEMPLATES, createBoardTemplateItems } from './boardTemplates';
import { attachmentBasePath } from '../files/attachmentTransport';
import { boardCloneManifestPath, boardPath, boardTemplatesPath } from '../../../shared/api/routes';

const TEMPLATE_ID_PATTERN = /^[0-9A-Za-z_-]{1,128}$/;
const CUSTOM_TEMPLATE_PREFIX = 'custom:';
const EMPTY_CUSTOM_TEMPLATES = Object.freeze([]);

const readJsonResponse = async (response: any, fallbackMessage: any) => {
  let payload;
  try { payload = await response.json(); } catch { payload = null; }
  if (!response.ok) throw new Error(typeof payload?.error === 'string' ? payload.error : fallbackMessage);
  return payload;
};

const customTemplateId = (id: any) => `${CUSTOM_TEMPLATE_PREFIX}${id}`;
const isCustomTemplateId = (id: any) => typeof id === 'string' && id.startsWith(CUSTOM_TEMPLATE_PREFIX);

const normalizeCustomTemplates = (value: any) => {
  if (!Array.isArray(value)) return [];
  return value.flatMap(template => {
    if (!template || typeof template !== 'object' || typeof template.id !== 'string' || !TEMPLATE_ID_PATTERN.test(template.id)
        || typeof template.title !== 'string' || !Number.isSafeInteger(template.revision) || template.revision < 0) return [];
    return [{
      id: customTemplateId(template.id),
      customBoardId: template.id,
      revision: template.revision,
      name: template.title.trim() || 'New Board',
      description: 'Custom template created from one of your boards.',
      category: 'custom',
      quick: false
    }];
  });
};

const validateSourceRevisions = (value: any, templateBoardId: any) => value && typeof value === 'object'
  && !Array.isArray(value) && Object.keys(value).length > 0
  && Object.keys(value).every(id => TEMPLATE_ID_PATTERN.test(id))
  && Object.values<any>(value).every((revision: any) => Number.isSafeInteger(revision) && revision >= 0)
  && Object.hasOwn(value, templateBoardId);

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
}: any) {
  const visitKey = actorKey && stableBoardId ? `${actorKey}\u0000${boardKey}\u0000${stableBoardId}` : null;
  const [visitState, setVisitState] = useState(() => ({ visitKey, evaluated: false, eligible: false, dismissed: false }));
  const [selectionState, setSelectionState] = useState(() => ({ visitKey, templateId: null as any }));
  const [exampleState, setExampleState] = useState(() => ({ visitKey, keep: false }));
  const [applyingState, setApplyingState] = useState<any>(null);
  const [errorState, setErrorState] = useState({ visitKey, message: '' });
  const [customState, setCustomState] = useState<any>({ visitKey, templates: EMPTY_CUSTOM_TEMPLATES, loaded: false, error: '' });
  const [customPreviewState, setCustomPreviewState] = useState({ visitKey, templateId: null, items: null, attachments: null, attachmentPath: '', loading: false, error: '' });
  const [customRequestAttempt, setCustomRequestAttempt] = useState(0);
  const [previewRequestAttempt, setPreviewRequestAttempt] = useState(0);
  const applyingRef = useRef((null as symbol | null));
  const currentVisitRef = useRef(visitKey);
  const applyAbortRef = useRef<any>(null);

  useEffect(() => {
    if (currentVisitRef.current === visitKey) return;
    currentVisitRef.current = visitKey;
    applyingRef.current = null;
    applyAbortRef.current?.abort();
    applyAbortRef.current = null;
    setVisitState({ visitKey, evaluated: false, eligible: false, dismissed: false });
    setSelectionState({ visitKey, templateId: null });
    setExampleState({ visitKey, keep: false });
    setApplyingState(null);
    setErrorState({ visitKey, message: '' });
    setCustomState({ visitKey, templates: EMPTY_CUSTOM_TEMPLATES, loaded: false, error: '' });
    setCustomPreviewState({ visitKey, templateId: null, items: null, attachments: null, attachmentPath: '', loading: false, error: '' });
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
    && coordinatorBoard?.payload?.isTemplate !== true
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
          && coordinatorBoard?.payload?.isTemplate !== true
          && Array.isArray(items) && items.length === 0
          && Array.isArray(coordinatorItems) && coordinatorItems.length === 0)
      }
      : current);
  }, [accessRole, boardKey, boardLoaded, boardTrashed, coordinatorBoard?.payload?.isTemplate, coordinatorItems, isHomeBoard, isReadOnly, items, loadedBoardKey, loadError, operationCoordinator.hasPending, operationCoordinator.status, visitKey, visitState.evaluated, visitState.visitKey]);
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

  useEffect(() => {
    if (!open || accessRole !== 'owner' || !stableBoardId || !visitKey
        || (customState.visitKey === visitKey && customState.loaded)) return undefined;
    const controller = new AbortController();
    fetch(boardTemplatesPath, {
      credentials: 'same-origin', cache: 'no-store', signal: controller.signal,
      headers: { Accept: 'application/json' }
    }).then(response => readJsonResponse(response, 'Custom templates could not be loaded.'))
      .then(payload => {
        const templates = normalizeCustomTemplates(payload?.templates);
        if (!controller.signal.aborted && currentVisitRef.current === visitKey) {
          setCustomState({ visitKey, templates, loaded: true, error: '' });
        }
      })
      .catch(cause => {
        if (controller.signal.aborted || cause?.name === 'AbortError') return;
        if (currentVisitRef.current === visitKey) {
          setCustomState({ visitKey, templates: EMPTY_CUSTOM_TEMPLATES, loaded: true,
            error: cause?.message || 'Custom templates could not be loaded.' });
        }
      });
    return () => controller.abort();
  }, [accessRole, customRequestAttempt, customState.loaded, customState.visitKey, open, stableBoardId, visitKey]);

  const customTemplates = customState.visitKey === visitKey ? customState.templates : EMPTY_CUSTOM_TEMPLATES;
  const customTemplatesError = customState.visitKey === visitKey ? customState.error : '';
  const customTemplatesLoading = open && accessRole === 'owner'
    && (customState.visitKey !== visitKey || !customState.loaded);
  const templates = useMemo(() => [...BOARD_TEMPLATES, ...customTemplates], [customTemplates]);
  const categories = useMemo(() => customTemplates.length || customTemplatesLoading || customTemplatesError
    ? [...BOARD_TEMPLATE_CATEGORIES, {
      id: 'custom', name: 'Your custom templates', count: customTemplates.length,
      loading: customTemplatesLoading, error: customTemplatesError, ownerOnly: true
    }]
    : BOARD_TEMPLATE_CATEGORIES,
  [customTemplates, customTemplatesError, customTemplatesLoading]);
  const selectedCustomTemplate: any = customTemplates.find((template: any) => template.id === selectedTemplateId) || null;

  useEffect(() => {
    if (!open || !selectedCustomTemplate || !visitKey) return undefined;
    const controller = new AbortController();
    const selectedId = selectedCustomTemplate.id;
    fetch(boardPath(selectedCustomTemplate.customBoardId), {
      credentials: 'same-origin', cache: 'no-store', signal: controller.signal,
      headers: { Accept: 'application/json' }
    }).then(response => readJsonResponse(response, 'This custom template is no longer available.'))
      .then(payload => {
        const live = liveStateRef.current;
        if (payload?.boardId !== selectedCustomTemplate.customBoardId || !Array.isArray(payload?.items)
            || !payload.attachments || typeof payload.attachments !== 'object' || Array.isArray(payload.attachments)
            || payload.ownerUserId !== live?.ownerUserId
            || payload.accessRole !== 'owner' || payload.isTemplate !== true
            || payload.trashed === true || payload.readOnly === true
            || payload.revision !== selectedCustomTemplate.revision) {
          throw new Error('This custom template changed. Close the chooser and open it again.');
        }
        if (!controller.signal.aborted && currentVisitRef.current === visitKey
            && selectionState.visitKey === visitKey && selectionState.templateId === selectedId) {
          setCustomPreviewState({ visitKey, templateId: selectedId, items: payload.items,
            attachments: payload.attachments,
            attachmentPath: attachmentBasePath('owner', selectedCustomTemplate.customBoardId),
            loading: false, error: '' });
        }
      })
      .catch(cause => {
        if (controller.signal.aborted || cause?.name === 'AbortError') return;
        if (currentVisitRef.current === visitKey && selectionState.visitKey === visitKey
            && selectionState.templateId === selectedId) {
          setCustomPreviewState({ visitKey, templateId: selectedId, items: null, attachments: null, attachmentPath: '', loading: false,
            error: cause?.message || 'This custom template could not be previewed.' });
        }
      });
    return () => controller.abort();
  }, [liveStateRef, open, previewRequestAttempt, selectedCustomTemplate, selectionState.templateId, selectionState.visitKey, visitKey]);

  const previewItems = useMemo(() => {
    if (!selectedTemplateId) return null;
    if (!isCustomTemplateId(selectedTemplateId)) return createBoardTemplateItems(selectedTemplateId, { keepExampleContent });
    return customPreviewState.visitKey === visitKey && customPreviewState.templateId === selectedTemplateId
      ? (customPreviewState.items || []) : [];
  }, [customPreviewState.items, customPreviewState.templateId, customPreviewState.visitKey, keepExampleContent, selectedTemplateId, visitKey]);

  const close = useCallback(() => {
    if (!visitKey) return;
    applyAbortRef.current?.abort();
    applyAbortRef.current = null;
    setVisitState(current => current.visitKey === visitKey ? { ...current, dismissed: true } : current);
    setSelectionState({ visitKey, templateId: null });
    setErrorState({ visitKey, message: '' });
  }, [visitKey]);

  const selectTemplate = useCallback((templateId: any) => {
    if (templateId !== null && !BOARD_TEMPLATES.some(template => template.id === templateId)
        && !customTemplates.some((template: any) => template.id === templateId)) return;
    setSelectionState({ visitKey, templateId });
    if (isCustomTemplateId(templateId)) {
      setCustomPreviewState({ visitKey, templateId, items: null, attachments: null, attachmentPath: '', loading: true, error: '' });
      setPreviewRequestAttempt(current => current + 1);
    }
    setErrorState({ visitKey, message: '' });
  }, [customTemplates, visitKey]);
  const retryCustomTemplates = useCallback(() => {
    setCustomState({ visitKey, templates: EMPTY_CUSTOM_TEMPLATES, loaded: false, error: '' });
    setCustomRequestAttempt(current => current + 1);
  }, [visitKey]);
  const retryCustomPreview = useCallback(() => {
    if (!selectedCustomTemplate) return;
    setCustomPreviewState({ visitKey, templateId: selectedCustomTemplate.id, items: null,
      attachments: null, attachmentPath: '', loading: true, error: '' });
    setPreviewRequestAttempt(current => current + 1);
  }, [selectedCustomTemplate, visitKey]);
  const setExampleContent = useCallback((keep: any) => {
    setExampleState({ visitKey, keep: keep === true });
  }, [visitKey]);

  const apply = useCallback(async () => {
    if (!selectedTemplateId || !visitKey || applyingRef.current !== null) return false;
    const live = liveStateRef.current;
    const expected = { actorKey, boardKey, stableBoardId, visitKey };
    const isCurrent = () => {
      const current = liveStateRef.current;
      const result = currentVisitRef.current === expected.visitKey
        && current?.actorIdentity === expected.actorKey
        && current?.boardKey === expected.boardKey
        && current?.stableBoardId === expected.stableBoardId
        && current?.loadedBoardKey === expected.boardKey
        && current?.boardLoaded === true
        && current?.templateSuggestions !== false
        && current?.serverReadOnly === false
        && current?.presentationActive !== true
        && !current?.boardTrashed
        && ['owner', 'editor'].includes(current?.accessRole);
      return result;
    };
    const isEmptyCurrent = () => {
      const current = liveStateRef.current;
      return isCurrent() && Array.isArray(current?.allItems) && current.allItems.length === 0;
    };
    if (!live || live.isReadOnly !== false || !isEmptyCurrent() || !open || live.allItems?.length !== 0
        || operationCoordinator.status !== 'saved' || operationCoordinator.hasPending) {
      setErrorState({ visitKey, message: 'This board changed. Keep its current content and try again on an empty board.' });
      return false;
    }

    const applyToken = Symbol('template-apply');
    applyingRef.current = applyToken;
    setApplyingState(visitKey);
    setErrorState({ visitKey, message: '' });
    const controller = new AbortController();
    applyAbortRef.current = controller;
    try {
      if (selectedCustomTemplate) {
        if (live.accessRole !== 'owner' || live.namespace !== 'owner' || live.ownerUserId !== live.actorId) {
          throw new Error('Only board owners can apply custom templates.');
        }
        const manifestResponse = await fetch(boardCloneManifestPath(false, stableBoardId), {
          method: 'POST', credentials: 'same-origin', cache: 'no-store', signal: controller.signal,
          headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify({ sources: [{ boardId: selectedCustomTemplate.customBoardId, namespace: 'owner' }] })
        });
        const manifest = await readJsonResponse(manifestResponse, 'The custom template could not be prepared.');
        if (!isEmptyCurrent()) return false;
        if (manifest?.ownerUserId !== live.ownerUserId
            || !Array.isArray(manifest.sources)
            || !manifest.sources.some((source: any) => source?.boardId === selectedCustomTemplate.customBoardId)
            || !validateSourceRevisions(manifest.revisions, selectedCustomTemplate.customBoardId)) {
          throw new Error('The custom template changed. Close the chooser and open it again.');
        }
        if (manifest.revisions[selectedCustomTemplate.customBoardId] !== selectedCustomTemplate.revision) {
          throw new Error('The custom template changed. Close the chooser and open it again.');
        }
        if (typeof operationCoordinator.applyBoardTemplate !== 'function') {
          throw new Error('Custom template application is not available yet.');
        }
        applyAbortRef.current = null;
        await operationCoordinator.applyBoardTemplate(boardKey, {
          templateBoardId: selectedCustomTemplate.customBoardId,
          sourceRevisions: manifest.revisions
        }, { isCurrent: isEmptyCurrent });
        if (currentVisitRef.current === visitKey) close();
        return true;
      }

      let applied = false;
      const createdItems = createBoardTemplateItems(selectedTemplateId, { keepExampleContent });
      setAllItems((previous: any) => {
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
      if (operationCoordinator.status !== 'saved' || operationCoordinator.hasPending) {
        onMessage?.(operationCoordinator.error || 'The template is on this board. Saving will retry when possible.');
      }
      return true;
    } catch (cause: any) {
      if (isCurrent()) {
        setErrorState({ visitKey, message: cause?.message || 'The template could not be applied.' });
      }
      return false;
    } finally {
      if (applyAbortRef.current === controller) applyAbortRef.current = null;
      if (applyingRef.current === applyToken) {
        applyingRef.current = null;
        setApplyingState((current: any) => current === visitKey ? null : current);
      }
    }
  }, [actorKey, boardKey, close, keepExampleContent, liveStateRef, onMessage, open, operationCoordinator, selectedCustomTemplate, selectedTemplateId, setAllItems, stableBoardId, visitKey]);

  return {
    open,
    categories,
    templates,
    selectedTemplateId,
    selectTemplate,
    keepExampleContent,
    setKeepExampleContent: setExampleContent,
    previewItems: open ? previewItems : null,
    applying,
    error,
    customTemplatesLoading,
    customTemplatesError,
    customPreviewLoading: customPreviewState.visitKey === visitKey && customPreviewState.templateId === selectedTemplateId && customPreviewState.loading,
    customPreviewError: customPreviewState.visitKey === visitKey && customPreviewState.templateId === selectedTemplateId ? customPreviewState.error : '',
    previewAttachments: customPreviewState.visitKey === visitKey && customPreviewState.templateId === selectedTemplateId
      ? customPreviewState.attachments : null,
    previewAttachmentBasePath: customPreviewState.visitKey === visitKey && customPreviewState.templateId === selectedTemplateId
      ? customPreviewState.attachmentPath : '',
    retryCustomTemplates,
    retryCustomPreview,
    close,
    apply
  };
}
