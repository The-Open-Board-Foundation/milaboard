import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BOARD_TEMPLATES, countTemplateCategories, createBoardTemplateItems, type TemplateCategory, type TemplateMetadata } from './boardTemplates';
import { attachmentBasePath } from '../../../cards/file/attachmentTransport';
import { boardCloneManifestPath, boardPath, boardTemplatesPath } from '../../../shared/api/routes';

type ExtendedCatalog = typeof import('./extendedBoardTemplates').EXTENDED_BOARD_TEMPLATES;
type CatalogState = { catalog?: ExtendedCatalog; loading?: boolean; error?: string };

function useExtendedTemplateCatalog() {
  const [state, setState] = useState<CatalogState>({});
  const loadCatalog = useCallback(() => {
    if (state.catalog || state.loading) return;
    setState({ loading: true });
    void import('./extendedBoardTemplates').then(({ EXTENDED_BOARD_TEMPLATES }) => {
      setState({ catalog: EXTENDED_BOARD_TEMPLATES });
    }).catch(() => {
      setState({ error: 'More templates could not be loaded.' });
    });
  }, [state.catalog, state.loading]);
  return { ...state, loadCatalog };
}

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

const isEmptyArray = (value: any) => Array.isArray(value) && value.length === 0;

const canEditTemplateTarget = (board: any) => board?.boardLoaded === true
  && board.templateSuggestions !== false && board.serverReadOnly === false
  && board.presentationActive !== true && !board.boardTrashed
  && ['owner', 'editor'].includes(board.accessRole);

const isCoordinatorBoardEmpty = (board: any, items: any) => isEmptyArray(items)
  && isEmptyArray(board?.items);

const canOfferTemplates = ({ visitKey, templateSuggestions, boardLoaded, loadedBoardKey, boardKey, isHomeBoard, coordinatorBoard,
  boardTrashed, loadError, isReadOnly, accessRole, items, operationCoordinator }: any) => Boolean(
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
  && isCoordinatorBoardEmpty(coordinatorBoard, items)
  && operationCoordinator.status === 'saved'
  && !operationCoordinator.hasPending
);

const isPlainObject = (value: any) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const isCustomPreviewPayloadValid = (payload: any, template: any, live: any) => payload?.boardId === template.customBoardId
  && Array.isArray(payload?.items)
  && isPlainObject(payload.attachments)
  && payload.ownerUserId === live?.ownerUserId
  && payload.accessRole === 'owner' && payload.isTemplate === true
  && payload.trashed !== true && payload.readOnly !== true
  && payload.revision === template.revision;

const isLiveTemplateTarget = (current: any, expected: any, currentVisitKey: any) => currentVisitKey === expected.visitKey
  && current?.actorIdentity === expected.actorKey
  && current?.boardKey === expected.boardKey
  && current?.stableBoardId === expected.stableBoardId
  && current?.loadedBoardKey === expected.boardKey
  && canEditTemplateTarget(current);

const isCustomManifestCurrent = (manifest: any, template: any, live: any) => manifest?.ownerUserId === live.ownerUserId
  && Array.isArray(manifest.sources)
  && manifest.sources.some((source: any) => source?.boardId === template.customBoardId)
  && validateSourceRevisions(manifest.revisions, template.customBoardId);

const canStartApply = (live: any, open: boolean, operationCoordinator: any) => Boolean(live)
  && live.isReadOnly === false && open && live.allItems?.length === 0
  && operationCoordinator.status === 'saved' && !operationCoordinator.hasPending;

const getCustomTemplatesForVisit = (state: any, visitKey: string | null) => state.visitKey === visitKey
  ? state
  : { templates: EMPTY_CUSTOM_TEMPLATES, error: '' };

const customPreviewResult = (current: boolean, state: any) => current
  ? { customPreviewLoading: state.loading, customPreviewError: state.error, previewAttachments: state.attachments, previewAttachmentBasePath: state.attachmentPath }
  : { customPreviewLoading: false, customPreviewError: '', previewAttachments: null, previewAttachmentBasePath: '' };

const emptyCustomPreview = (visitKey: any, templateId: any, loading: boolean, error = '') => ({
  visitKey, templateId, items: null, attachments: null, attachmentPath: '', loading, error
});

async function fetchCustomTemplateManifest(stableBoardId: any, template: any, signal: AbortSignal) {
  const manifestResponse = await fetch(boardCloneManifestPath(false, stableBoardId), {
    method: 'POST', credentials: 'same-origin', cache: 'no-store', signal,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ sources: [{ boardId: template.customBoardId, namespace: 'owner' }] })
  });
  return readJsonResponse(manifestResponse, 'The custom template could not be prepared.');
}

function assertCustomManifest(manifest: any, template: any, live: any) {
  if (!isCustomManifestCurrent(manifest, template, live)
      || manifest.revisions[template.customBoardId] !== template.revision) {
    throw new Error('The custom template changed. Close the chooser and open it again.');
  }
}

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
  const [visitState, setVisitState] = useState(() => ({ visitKey, dismissed: false }));
  const [selectionState, setSelectionState] = useState(() => ({ visitKey, templateId: null as any }));
  const [exampleState, setExampleState] = useState(() => ({ visitKey, keep: true }));
  const [applyingState, setApplyingState] = useState<any>(null);
  const [errorState, setErrorState] = useState({ visitKey, message: '' });
  const [customState, setCustomState] = useState<any>({ visitKey, templates: EMPTY_CUSTOM_TEMPLATES, loaded: false, error: '' });
  const [customPreviewState, setCustomPreviewState] = useState<any>(() => emptyCustomPreview(visitKey, null, false));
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
    setVisitState({ visitKey, dismissed: false });
    setSelectionState({ visitKey, templateId: null });
    setExampleState({ visitKey, keep: true });
    setApplyingState(null);
    setErrorState({ visitKey, message: '' });
    setCustomState({ visitKey, templates: EMPTY_CUSTOM_TEMPLATES, loaded: false, error: '' });
    setCustomPreviewState(emptyCustomPreview(visitKey, null, false));
  }, [visitKey]);

  const canOffer = canOfferTemplates({
    visitKey, templateSuggestions, boardLoaded, loadedBoardKey, boardKey, isHomeBoard,
    coordinatorBoard: operationCoordinator.getBoard(boardKey),
    boardTrashed, loadError, isReadOnly, accessRole, items, operationCoordinator
  });
  const dismissedThisVisit = visitState.visitKey === visitKey && visitState.dismissed;
  useEffect(() => {
    if (!visitKey || !Array.isArray(items) || items.length === 0) return;
    // Once content is on the board, clear any prior dismissal and preview selection
    // so clearing the board back to empty will offer templates again.
    if (dismissedThisVisit) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setVisitState(current => current.visitKey === visitKey && current.dismissed
        ? { ...current, dismissed: false }
        : current);
    }
    if (selectionState.visitKey === visitKey && selectionState.templateId !== null) {
      setSelectionState({ visitKey, templateId: null });
    }
  }, [dismissedThisVisit, items, selectionState.templateId, selectionState.visitKey, visitKey]);
  const open = canOffer && !dismissedThisVisit && !blockedByOverlay;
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

  const { templates: customTemplates, error: customTemplatesError } = getCustomTemplatesForVisit(customState, visitKey);
  const customTemplatesLoading = open && accessRole === 'owner'
    && (customState.visitKey !== visitKey || !customState.loaded);
  const { catalog, loadCatalog, loading: catalogLoading, error: catalogError } = useExtendedTemplateCatalog();
  const catalogDefinitions = useMemo(() => new Map(catalog?.map(entry => [entry.metadata.id, entry.definition])), [catalog]);
  const templates = useMemo<TemplateMetadata[]>(() => [
    ...BOARD_TEMPLATES,
    ...(catalog?.map(entry => entry.metadata) ?? []),
    ...customTemplates
  ], [catalog, customTemplates]);
  const categories = useMemo<TemplateCategory[]>(() => {
    const builtIn = countTemplateCategories(templates);
    return customTemplates.length || customTemplatesLoading || customTemplatesError
      ? [...builtIn, { id: 'custom', name: 'Your custom templates', count: customTemplates.length, loading: customTemplatesLoading }]
      : builtIn;
  }, [templates, customTemplates.length, customTemplatesError, customTemplatesLoading]);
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
        if (!isCustomPreviewPayloadValid(payload, selectedCustomTemplate, liveStateRef.current)) {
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
          setCustomPreviewState(emptyCustomPreview(visitKey, selectedId, false,
            cause?.message || 'This custom template could not be previewed.'));
        }
      });
    return () => controller.abort();
  }, [liveStateRef, open, previewRequestAttempt, selectedCustomTemplate, selectionState.templateId, selectionState.visitKey, visitKey]);

  const customPreviewCurrent = customPreviewState.visitKey === visitKey && customPreviewState.templateId === selectedTemplateId;
  const previewItems = useMemo(() => {
    if (!selectedTemplateId) return null;
    if (!isCustomTemplateId(selectedTemplateId)) return createBoardTemplateItems(selectedTemplateId, { keepExampleContent }, catalogDefinitions.get(selectedTemplateId));
    return customPreviewCurrent ? (customPreviewState.items || []) : [];
  }, [catalogDefinitions, customPreviewCurrent, customPreviewState.items, keepExampleContent, selectedTemplateId]);

  const close = useCallback(() => {
    if (!visitKey) return;
    applyAbortRef.current?.abort();
    applyAbortRef.current = null;
    setVisitState(current => current.visitKey === visitKey ? { ...current, dismissed: true } : current);
    setSelectionState({ visitKey, templateId: null });
    setErrorState({ visitKey, message: '' });
  }, [visitKey]);

  const selectTemplate = useCallback((templateId: any) => {
    if (templateId !== null && !templates.some(template => template.id === templateId)) return;
    setSelectionState({ visitKey, templateId });
    if (isCustomTemplateId(templateId)) {
      setCustomPreviewState(emptyCustomPreview(visitKey, templateId, true));
      setPreviewRequestAttempt(current => current + 1);
    }
    setErrorState({ visitKey, message: '' });
  }, [templates, visitKey]);
  const retryCustomTemplates = useCallback(() => {
    setCustomState({ visitKey, templates: EMPTY_CUSTOM_TEMPLATES, loaded: false, error: '' });
    setCustomRequestAttempt(current => current + 1);
  }, [visitKey]);
  const retryCustomPreview = useCallback(() => {
    if (!selectedCustomTemplate) return;
    setCustomPreviewState(emptyCustomPreview(visitKey, selectedCustomTemplate.id, true));
    setPreviewRequestAttempt(current => current + 1);
  }, [selectedCustomTemplate, visitKey]);
  const setExampleContent = useCallback((keep: any) => {
    setExampleState({ visitKey, keep: keep === true });
  }, [visitKey]);

  const applyCustomTemplate = useCallback(async (live: any, signal: AbortSignal, isEmptyCurrent: () => boolean) => {
    if (live.accessRole !== 'owner' || live.namespace !== 'owner' || live.ownerUserId !== live.actorId) {
      throw new Error('Only board owners can apply custom templates.');
    }
    const manifest = await fetchCustomTemplateManifest(stableBoardId, selectedCustomTemplate, signal);
    if (!isEmptyCurrent()) return false;
    assertCustomManifest(manifest, selectedCustomTemplate, live);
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
  }, [boardKey, close, operationCoordinator, selectedCustomTemplate, stableBoardId, visitKey]);

  const applyBuiltInTemplate = useCallback(async (isCurrent: () => boolean) => {
    let applied = false;
    const createdItems = createBoardTemplateItems(selectedTemplateId, { keepExampleContent }, catalogDefinitions.get(selectedTemplateId));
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
  }, [catalogDefinitions, close, keepExampleContent, onMessage, operationCoordinator, selectedTemplateId, setAllItems]);

  const apply = useCallback(async () => {
    if (!selectedTemplateId || !visitKey || applyingRef.current !== null) return false;
    const live = liveStateRef.current;
    const expected = { actorKey, boardKey, stableBoardId, visitKey };
    const isCurrent = () => isLiveTemplateTarget(liveStateRef.current, expected, currentVisitRef.current);
    const isEmptyCurrent = () => isCurrent() && isEmptyArray(liveStateRef.current?.allItems);
    if (!canStartApply(live, open, operationCoordinator) || !isEmptyCurrent()) {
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
      return selectedCustomTemplate
        ? await applyCustomTemplate(live, controller.signal, isEmptyCurrent)
        : await applyBuiltInTemplate(isCurrent);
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
  }, [actorKey, applyBuiltInTemplate, applyCustomTemplate, boardKey, liveStateRef, open, operationCoordinator, selectedCustomTemplate, selectedTemplateId, stableBoardId, visitKey]);

  return {
    open,
    categories,
    templates,
    loadCatalog,
    catalogLoading,
    catalogError,
    selectedTemplateId,
    selectTemplate,
    keepExampleContent,
    setKeepExampleContent: setExampleContent,
    previewItems: open ? previewItems : null,
    applying,
    error,
    customTemplatesLoading,
    customTemplatesError,
    ...customPreviewResult(customPreviewCurrent, customPreviewState),
    retryCustomTemplates,
    retryCustomPreview,
    close,
    apply
  };
}
