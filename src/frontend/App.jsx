import  { lazy, Suspense, useState, useRef, useEffect, useCallback, useMemo, useReducer } from 'react';
import { Loader2 } from 'lucide-react';
import SharingModal from './components/SharingModal.jsx';
import TopBar from './components/TopBar.jsx';
import AccountMenu from './components/AccountMenu.jsx';
import Sidebar from './components/Sidebar.jsx';
import DrawingToolbar from './components/DrawingToolbar.jsx';
import BoardContextMenu from './components/BoardContextMenu.jsx';
import BoardCanvas from './components/BoardCanvas.jsx';
import UnsortedPanel from './components/UnsortedPanel.jsx';
import SearchPalette from './components/SearchPalette.jsx';
import { useAuth } from './hooks/useAuth.js';
import { useTheme } from './hooks/useTheme.js';
import { useBoardData } from './hooks/useBoardData.js';
import { useUnsortedData } from './hooks/useUnsortedData.js';
import { useServerSettings } from './hooks/useServerSettings.js';
import { usePointerInteractions } from './hooks/usePointerInteractions.js';
import { useItemActions } from './hooks/useItemActions.js';
import { useBoardKeyboardShortcuts } from './hooks/useBoardKeyboardShortcuts.js';
import { useOperationCoordinator } from './hooks/useOperationCoordinator.js';
import { dist2, distToSegmentSquared } from './lib/geometry.js';
import { getAdaptiveColor } from './lib/colors.js';
import { keepRenderableArrows } from './lib/items.js';
import { removeItems } from '../shared/domain/boardItems.js';
import { api } from './lib/api.js';
import {
  getBoardIdFromPath,
  getBoardPathForId,
  getInvitationFromPath,
  getSharedBoardIdFromPath,
  getSharedBoardPath,
  getSettingsTabFromPath,
  settingsTabToPath
} from './lib/routes.js';
import { tools, toolRegistry, resolveDropSpec } from './tools/registry.jsx';
import { createId } from '../shared/id.js';
import { useCanvasViewport } from './features/canvas/useCanvasViewport.js';

// Modal/gate views are code-split: they're not needed for the initial board render.
const SettingsModal = lazy(() => import('./components/SettingsModal.jsx'));
const LoginPage = lazy(() => import('./components/LoginPage.jsx'));
const LandingPage = lazy(() => import('./components/LandingPage.jsx'));

const authSpinner = (
  <div className="flex items-center justify-center min-h-screen w-full bg-zinc-950">
    <Loader2 size={28} className="text-violet-400 animate-spin" />
  </div>
);

export default function App() {
  const { authState, setAuthState, logout } = useAuth();
  const [registrationAllowed, setRegistrationAllowed] = useState(null);
  const [sharingEnabled, setSharingEnabled] = useState(false);
  useEffect(() => {
    api.get('/api/config').then((config) => {
      setRegistrationAllowed(config?.allowRegistration === true);
      setSharingEnabled(config?.sharingEnabled === true);
    }).catch(() => setRegistrationAllowed(false));
  }, []);
  const [unauthPath, setUnauthPath] = useState(window.location.pathname);
  const handleUnauthorized = useCallback(() => setAuthState(false), [setAuthState]);
  const operationCoordinator = useOperationCoordinator({ authState, onUnauthorized: handleUnauthorized });
  const { undo: coordinatorUndo, redo: coordinatorRedo, canUndo, canRedo } = operationCoordinator;
  const { settings, saveSettings } = useServerSettings(authState, handleUnauthorized);
  const userSettings = settings.user;
  const canvasSettings = settings.canvas;
  const themeMode = settings.themeMode;
  const saveUserSettings = useCallback((user) => saveSettings({ ...settings, user }), [saveSettings, settings]);
  const saveCanvasSettings = useCallback((canvas) => saveSettings({ ...settings, canvas }), [saveSettings, settings]);
  const setThemeMode = useCallback((nextThemeMode) => saveSettings({ ...settings, themeMode: nextThemeMode }), [saveSettings, settings]);
  const { theme } = useTheme(themeMode);
  // Each account has its own public home board id (used in URLs); the server
  // resolves it back to that account's root board.
  const homeBoardId = authState?.homeBoardId;
  const [sharedModalOpen, setSharedModalOpen] = useState(false);
  const [refreshBusy, setRefreshBusy] = useState(false);
  const [refreshMessage, setRefreshMessage] = useState('');
  const [sharingModalMode, setSharingModalMode] = useState('shared');
  const [sharedBoardMode, setSharedBoardMode] = useState(() => Boolean(getSharedBoardIdFromPath() || getInvitationFromPath()));
  const [inviteNotice, setInviteNotice] = useState('');
  const inviteHandledRef = useRef(false);
  const initialInvitation = getInvitationFromPath();
  const invitationRef = useRef(initialInvitation);
  const inviteTokenRef = useRef(new URLSearchParams(window.location.search).get('invite') || initialInvitation?.token);
  const accountName = authState && [authState.firstName, authState.lastName]
    .filter(Boolean)
    .join(' ');
  const updateAccount = useCallback(async (changes) => {
    const profile = await api.put('/api/account/profile', changes);
    setAuthState((current) => ({ ...current, ...profile }));
    return profile;
  }, [setAuthState]);
  const deleteAccount = useCallback(async ({ email, currentPassword }) => {
    await api.delete('/api/account', { email, currentPassword });
    // Reloading discards all in-memory board/settings state after the server
    // has removed the account and cleared its session cookie.
    window.location.href = '/';
  }, []);

  const adapt = useCallback((c) => getAdaptiveColor(c, theme), [theme]);

  const { boardRef, transform, setTransform, resetViewport, centerOnItem, handleWheel } = useCanvasViewport();
  const [isDraggingOverTrash, setIsDraggingOverTrash] = useState(false);
  const [isDraggingOverUnsorted, setIsDraggingOverUnsorted] = useState(false);
  const [isUnsortedOpen, setIsUnsortedOpen] = useState(false);
  const [dropTargetColumnId, setDropTargetColumnId] = useState(null);
  // dragState is a ref, so renders that read it (isBeingDragged) need a kick when a drag ends
  const [, bumpDragRender] = useReducer(c => c + 1, 0);

  // Selection & Interaction States
  const [selectedItemIds, setSelectedItemIds] = useState([]);
  const [nestedSelection, setNestedSelection] = useState(null); // { columnId, cardId }
  const [selectionBox, setSelectionBox] = useState(null); // Marquee Box
  const [editingItemId, setEditingItemId] = useState(null);

  // Drawing Tool State
  const [drawingMode, setDrawingMode] = useState(null); // null OR { tool: 'pen'|'eraser', itemId, strokes }
  const [brushSettings, setBrushSettings] = useState({ color: '#334155', size: 4 });

  const [cursorMode, setCursorMode] = useState('auto'); // auto, grabbing, nwse-resize, crosshair
  const [contextMenu, setContextMenu] = useState({ visible: false, x: 0, y: 0, itemId: null, columnId: null });
  const [isMoreToolbarOpen, setIsMoreToolbarOpen] = useState(false);
  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);

  // Settings States
  const [isSettingsOpen, setIsSettingsOpen] = useState(() => Boolean(getSettingsTabFromPath()));
  const [settingsTab, setSettingsTab] = useState(() => getSettingsTabFromPath() || 'account');
  const closeContextMenu = useCallback(() => setContextMenu({ visible: false, x: 0, y: 0, itemId: null, columnId: null }), []);

  // Refs
  const dragState = useRef(null); // active pointer interaction (also read by autosave)
  const clipboardRef = useRef([]);
  const liveStrokeRef = useRef(null);
  const liveLinkRef = useRef(null);
  const livePointsRef = useRef([]);
  const stateRef = useRef(null);
  const lastBoardPathRef = useRef(getSettingsTabFromPath() ? null : window.location.pathname);

  const {
    currentBoardId,
    setCurrentBoardId,
    items,
    setItems: rawSetItems,
    breadcrumbs,
    childCounts,
    saveStatus: boardSaveStatus,
    loadError,
    isLoaded: boardLoaded,
    refreshBoard,
    canEdit: boardCanEdit,
    accessRole,
    presence,
    sendPresence
  } = useBoardData({
    initialBoardId: getBoardIdFromPath(),
    authState,
    onUnauthorized: handleUnauthorized,
    readOnly: false,
    shared: sharedBoardMode,
    onBoardWillLoad: useCallback(() => {
      setSelectedItemIds([]);
      setEditingItemId(null);
      setNestedSelection(null);
      setContextMenu({ visible: false, x: 0, y: 0, itemId: null, columnId: null });
      resetViewport();
    }, [resetViewport]),
    operationCoordinator
  });
  const isReadOnly = sharedBoardMode && !boardCanEdit;

  const handleRefresh = useCallback(async () => {
    if (refreshBusy) return;
    setRefreshBusy(true);
    setRefreshMessage('');
    try {
      await refreshBoard();
    } catch (error) {
      setRefreshMessage(error?.message || 'Refresh failed.');
    } finally {
      setRefreshBusy(false);
    }
  }, [refreshBoard, refreshBusy]);

  useEffect(() => {
    if (!authState || authState === false) return;
    const token = inviteTokenRef.current;
    if (!token || inviteHandledRef.current) return;
    inviteHandledRef.current = true;
    api.post('/api/invites/accept', { token, ...(invitationRef.current?.boardId ? { boardId: invitationRef.current.boardId } : {}) }).then((result) => {
      const acceptedId = result?.boardId;
      if (acceptedId) {
        // Reload after acceptance so the shared read starts after membership
        // exists. This also removes the one-time token from the URL.
        window.location.replace(getSharedBoardPath(acceptedId));
        return;
      } else window.history.replaceState({}, '', window.location.pathname);
      setInviteNotice('Invitation accepted.');
      setSharingModalMode('shared'); setSharedModalOpen(true);
    }).catch((error) => { setInviteNotice(error.message || 'Invitation is invalid or expired.'); setSharingModalMode('shared'); setSharedModalOpen(true); });
  }, [authState, setCurrentBoardId]);
  const setItems = useCallback((updater) => { if (!isReadOnly) rawSetItems(updater); }, [rawSetItems, isReadOnly]);
  const undo = useCallback(() => isReadOnly ? false : coordinatorUndo?.(), [coordinatorUndo, isReadOnly]);
  const redo = useCallback(() => isReadOnly ? false : coordinatorRedo?.(), [coordinatorRedo, isReadOnly]);

  useEffect(() => {
    const isHomeBoard = currentBoardId === 'home' || currentBoardId === homeBoardId;
    const boardTitle = breadcrumbs[breadcrumbs.length - 1]?.title || 'Board';
    document.title = isHomeBoard ? 'Milaboard' : `${boardTitle} - Milaboard`;
  }, [breadcrumbs, currentBoardId, homeBoardId]);

  const handleUndo = useCallback(() => {
    if (!undo()) return;
    setSelectedItemIds([]);
    setEditingItemId(null);
  }, [undo]);
  const handleRedo = useCallback(() => {
    if (!redo()) return;
    setSelectedItemIds([]);
    setEditingItemId(null);
  }, [redo]);

  // The "unsorted" area — items not placed on any board. Loaded eagerly so
  // the pill shows its count without opening the panel.
  const { unsortedItems, setUnsortedItems, unsortedChildCounts, saveStatus: unsortedSaveStatus, isLoaded: unsortedLoaded } = useUnsortedData({
    authState: sharedBoardMode ? null : authState,
    onUnauthorized: handleUnauthorized,
    operationCoordinator
  });

  const gridSize = canvasSettings.gridSize;

  const snapToGrid = useCallback((value) => {
    if (!canvasSettings.snapToGrid) return value;
    return Math.round(value / gridSize) * gridSize;
  }, [canvasSettings.snapToGrid, gridSize]);

  // Live mirror for identity-stable callbacks (global hotkeys, openBoard)
  stateRef.current = { items, selectedItemIds, nestedSelection, drawingMode, gridSize, breadcrumbs, homeBoardId, editingItemId };

  // O(1) selection lookups for the render path
  const selectedIdSet = useMemo(() => new Set(selectedItemIds), [selectedItemIds]);

  const chooseSearchResult = useCallback((item) => {
    centerOnItem(item, gridSize);
    setSelectedItemIds([item.id]);
    setEditingItemId(null);
    setIsSearchOpen(false);
  }, [centerOnItem, gridSize]);

  useEffect(() => {
    const openSearch = (event) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLocaleLowerCase() !== 'k') return;
      event.preventDefault();
      setIsSearchOpen(true);
    };
    window.addEventListener('keydown', openSearch);
    return () => window.removeEventListener('keydown', openSearch);
  }, []);

  // Removes the given items (and any arrows left dangling by their removal), clearing selection.
  const deleteItems = useCallback((ids) => {
    setItems(prev => removeItems(prev, ids));
    setSelectedItemIds([]);
  }, [setItems]);

  const deleteNestedCard = useCallback((target = stateRef.current.nestedSelection) => {
    if (!target) return;
    setItems(prev => prev.map(item => item.id === target.columnId
      ? { ...item, data: { ...item.data, cards: (item.data.cards || []).filter(card => card.id !== target.cardId) } }
      : item));
    setNestedSelection(null);
    setSelectedItemIds([]);
  }, [setItems]);

  const showCardContextMenu = useCallback((e, column, card) => {
    e.preventDefault();
    e.stopPropagation();
    setNestedSelection({ columnId: column.id, cardId: card.id });
    setContextMenu({ visible: true, x: e.clientX, y: e.clientY, itemId: card.id, columnId: column.id });
  }, []);

  // Moves the given board items into the unsorted area (arrows are positional
  // links, so they stay behind and get cleaned up if left dangling).
  const moveItemsToUnsorted = useCallback((ids) => {
    if (sharedBoardMode || !boardLoaded || !unsortedLoaded) return;
    const idSet = new Set(ids);
    const moved = stateRef.current.items.filter(i => idSet.has(i.id) && i.type !== 'arrow');
    if (moved.length === 0) return;
    const movedIds = new Set(moved.map(i => i.id));
    setItems(prev => keepRenderableArrows(prev.filter(i => !movedIds.has(i.id))));
    setUnsortedItems(prev => [...prev, ...moved]);
    setSelectedItemIds([]);
  }, [boardLoaded, unsortedLoaded, setItems, setUnsortedItems, sharedBoardMode]);

  const updateItemData = useCallback((id, newData) => (
    setItems(prev => prev.map(item => {
      if (item.id !== id) return item;
      const nextData = typeof newData === 'function' ? newData(item.data) : newData;
      return { ...item, data: { ...nextData, modifiedAt: Date.now() } };
    }))
  ), [setItems]);

  // Once the session is known, give the root route its account-specific home URL.
  useEffect(() => {
    if (!homeBoardId) return;
    if (getSettingsTabFromPath()) return;
    if (getInvitationFromPath()) return;
    const currentPath = window.location.pathname;
    const isBoardSlugPath = /^\/[^/]+\/[^/]+/.test(currentPath) && !currentPath.startsWith('/account/');
    if (isBoardSlugPath) {
      lastBoardPathRef.current = currentPath;
      return;
    }

    const normalizedPath = getBoardPathForId(getBoardIdFromPath(), undefined, homeBoardId);
    lastBoardPathRef.current = normalizedPath;
    window.history.replaceState({}, '', normalizedPath);
  }, [homeBoardId]);

  useBoardKeyboardShortcuts({
    stateRef,
    clipboardRef,
    deleteItems,
    setItems,
    setSelectedItemIds,
    deleteNestedCard,
    setEditingItemId,
    closeContextMenu,
    undo: handleUndo,
    redo: handleRedo,
    disabled: isReadOnly
  });

  // Tracks the current path while logged out so LandingPage/LoginPage can be
  // swapped in on browser back/forward without a full reload.
  useEffect(() => {
    const onUnauthPopState = () => setUnauthPath(window.location.pathname);
    window.addEventListener('popstate', onUnauthPopState);
    return () => window.removeEventListener('popstate', onUnauthPopState);
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      const nextSettingsTab = getSettingsTabFromPath();
      if (nextSettingsTab) {
        setSettingsTab(nextSettingsTab);
        setIsSettingsOpen(true);
        return;
      }

      const nextBoardId = getBoardIdFromPath();
      setSharedBoardMode(Boolean(getSharedBoardIdFromPath() || getInvitationFromPath()));
      lastBoardPathRef.current = window.location.pathname === '/' ? getBoardPathForId('home', undefined, homeBoardId) : window.location.pathname;
      setIsSettingsOpen(false);
      setCurrentBoardId(nextBoardId);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [setCurrentBoardId, homeBoardId]);

  const openBoard = useCallback((boardId) => {
    const { items, breadcrumbs, homeBoardId } = stateRef.current;
    const boardTitle = boardId === 'home'
      ? 'Home'
      : items.find((item) => item.id === boardId && item.type === 'board')?.data?.label
        || items.find((item) => item.type === 'shortcut' && item.data.targetBoardId === boardId)?.data?.label
        || breadcrumbs.find((crumb) => crumb.id === boardId)?.title
        || 'Board';
    const nextPath = sharedBoardMode ? getSharedBoardPath(boardId) : getBoardPathForId(boardId, boardTitle, homeBoardId);
    lastBoardPathRef.current = nextPath;
    window.history.pushState({}, '', nextPath);
    setIsSettingsOpen(false);
    setCurrentBoardId(boardId);
  }, [setCurrentBoardId, sharedBoardMode, homeBoardId]);

  const openSettings = useCallback((tab = 'account') => {
    const currentSettingsTab = getSettingsTabFromPath();
    if (!currentSettingsTab) {
      lastBoardPathRef.current = window.location.pathname === '/'
        ? getBoardPathForId('home', undefined, homeBoardId)
        : window.location.pathname;
    }

    const nextPath = settingsTabToPath[tab] || settingsTabToPath.account;
    window.history.pushState({}, '', nextPath);
    setSettingsTab(tab);
    setIsSettingsOpen(true);
    setIsAccountMenuOpen(false);
  }, [homeBoardId]);

  const changeSettingsTab = useCallback((tab) => {
    const nextPath = settingsTabToPath[tab] || settingsTabToPath.account;
    window.history.pushState({}, '', nextPath);
    setSettingsTab(tab);
  }, []);

  const closeSettings = useCallback(() => {
    window.history.pushState({}, '', lastBoardPathRef.current || getBoardPathForId(currentBoardId, undefined, homeBoardId));
    setIsSettingsOpen(false);
  }, [currentBoardId, homeBoardId]);

  const boardBackgroundColor = canvasSettings.boardBackgroundColor
    ? canvasSettings.boardBackgroundColor
    : (theme === 'light' ? '#e8e8e4' : '#292929');

  // --- DRAWING TOOL UTILS ---
  const eraseStrokesAt = useCallback((worldX, worldY) => {
    setDrawingMode(prev => {
      if (!prev) return prev;
      const ERASER_RADIUS_SQ = 150;

      const newStrokes = prev.strokes.filter(stroke => {
        if (stroke.points.length === 1) {
          return dist2({ x: worldX, y: worldY }, stroke.points[0]) >= ERASER_RADIUS_SQ;
        }
        for (let i = 0; i < stroke.points.length - 1; i++) {
          if (distToSegmentSquared({ x: worldX, y: worldY }, stroke.points[i], stroke.points[i + 1]) < ERASER_RADIUS_SQ) {
            return false;
          }
        }
        return true;
      });
      return { ...prev, strokes: newStrokes };
    });
  }, []);

  const startDrawing = () => setDrawingMode({ tool: 'pen', itemId: null, strokes: [] });
  const discardDrawing = () => { setDrawingMode(null); };

  const saveDrawing = () => {
    if (!drawingMode) return;

    if (drawingMode.strokes.length === 0) {
      if (drawingMode.columnId && drawingMode.itemId) {
        setItems(prev => prev.map(item => item.id === drawingMode.columnId
          ? { ...item, data: { ...item.data, cards: (item.data.cards || []).filter(card => card.id !== drawingMode.itemId) } }
          : item));
      } else if (drawingMode.itemId) {
        setItems(prev => prev.filter(i => i.id !== drawingMode.itemId));
      }
    } else {
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      drawingMode.strokes.forEach(s => s.points.forEach(p => {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }));

      minX -= 12; minY -= 12; maxX += 12; maxY += 12; // Add bounding box padding
      const w = Math.max(gridSize * 2, snapToGrid(maxX - minX));
      const h = Math.max(gridSize * 2, snapToGrid(maxY - minY));

      const normalizedStrokes = drawingMode.strokes.map(s => ({
        ...s,
        points: s.points.map(p => ({ x: p.x - minX, y: p.y - minY }))
      }));

      if (drawingMode.columnId && drawingMode.itemId) {
        // Nested drawings live in a column card. Update that card in place so
        // its id and the other cards in the column remain unchanged.
        setItems(prev => prev.map(item => item.id === drawingMode.columnId
          ? {
              ...item,
              data: {
                ...item.data,
                cards: (item.data.cards || []).map(card => card.id === drawingMode.itemId
                  ? { ...card, type: 'draw', data: { ...card.data, strokes: normalizedStrokes, width: w, height: h, originalWidth: w, originalHeight: h } }
                  : card)
              }
            }
          : item));
      } else if (drawingMode.itemId) {
        setItems(prev => prev.map(i => i.id === drawingMode.itemId ? {
          ...i, x: minX, y: minY, data: { ...i.data, strokes: normalizedStrokes, width: w, height: h, originalWidth: w, originalHeight: h }
        } : i));
      } else {
        const newItem = {
          id: createId(), type: 'draw', x: minX, y: minY,
          data: { strokes: normalizedStrokes, width: w, height: h, originalWidth: w, originalHeight: h, createdAt: Date.now() }
        };
        setItems(prev => [...prev, newItem]);
        setSelectedItemIds([newItem.id]);
      }
    }
    setDrawingMode(null);
  };

  useEffect(() => {
    if (!drawingMode) return;
    const handleDrawKeys = (e) => {
      if (e.key === 'Escape') discardDrawing();
      if (e.key === 'Enter') saveDrawing();
    };
    window.addEventListener('keydown', handleDrawKeys);
    return () => window.removeEventListener('keydown', handleDrawKeys);
  }, [drawingMode]);

  // --- POINTER INTERACTIONS (drag state machine lives in the hook) ---
  const {
    toWorld,
    getItemSize,
    findItemAt,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handlePointerLeave,
    handleItemPointerDown,
    handleCardPointerDown,
    handleResizePointerDown,
    handleLinkPointerDown,
    handleArrowCurvePointerDown,
    handleArrowAnchorPointerDown,
    handleArrowMovePointerDown
  } = usePointerInteractions({
    dragState,
    boardRef,
    liveStrokeRef,
    liveLinkRef,
    livePointsRef,
    items,
    setItems,
    selectedItemIds,
    setSelectedItemIds,
    setNestedSelection,
    setSelectionBox,
    transform,
    setTransform,
    drawingMode,
    setDrawingMode,
    brushSettings,
    contextMenu,
    closeContextMenu,
    setEditingItemId,
    setCursorMode,
    isDraggingOverTrash,
    setIsDraggingOverTrash,
    isDraggingOverUnsorted,
    setIsDraggingOverUnsorted,
    moveItemsToUnsorted,
    setDropTargetColumnId,
    gridSize,
    snapToGrid,
    eraseStrokesAt,
    deleteItems,
    onDragEnd: bumpDragRender
  });

  const handleLivePointerMove = useCallback((event) => {
    handlePointerMove(event);
    if (!boardRef.current || !sendPresence) return;
    const rect = boardRef.current.getBoundingClientRect();
    sendPresence({ cursor: {
      x: (event.clientX - rect.left - transform.x) / transform.scale,
      y: (event.clientY - rect.top - transform.y) / transform.scale
    } });
  }, [handlePointerMove, boardRef, sendPresence, transform]);
  const handleLivePointerLeave = useCallback((event) => {
    handlePointerLeave(event);
    sendPresence?.({ cursor: null });
  }, [handlePointerLeave, sendPresence]);

  useEffect(() => {
    if (!sendPresence) return;
    sendPresence({ selection: selectedItemIds.slice(0, 50) });
  }, [selectedItemIds, sendPresence]);

  // Selecting just-clicked items before opening the item context menu
  const showItemContextMenu = useCallback((e, item, isSelected) => {
    e.preventDefault();
    e.stopPropagation();
    setNestedSelection(null);
    if (!isSelected) setSelectedItemIds([item.id]);
    setContextMenu({ visible: true, x: e.clientX, y: e.clientY, itemId: item.id, columnId: null });
  }, []);

  // --- CONTEXT MENU ACTIONS ---
  const {
    createFromContextMenu,
    selectAllItems,
    sendSelectionToFront,
    sendSelectionToBack,
    duplicateSelection,
    deleteSelection,
    copySelection,
    cutSelection,
    openBoardInNewTab,
    renameItem,
    toggleLockSelection,
    groupSelectionIntoColumn,
    createShortcut
  } = useItemActions({
    items,
    setItems,
    selectedItemIds,
    setSelectedItemIds,
    setEditingItemId,
    contextMenu,
    closeContextMenu,
    gridSize,
    snapToGrid,
    toWorld,
    deleteItems,
    clipboardRef,
    homeBoardId,
    sharedBoardMode
  });

  // --- DRAG & DROP FROM SIDEBAR ---
  const handleDragStart = (e, type) => {
    e.dataTransfer.setData('application/board-item', type);
    e.dataTransfer.effectAllowed = 'copy';
    const spec = resolveDropSpec(type);
    const ghost = document.getElementById(`ghost-${type}`) || document.getElementById(`ghost-${spec.type}`);
    if (ghost && toolRegistry[spec.type]) {
      const { w, h } = getItemSize({ data: toolRegistry[spec.type].getInitialData() });
      e.dataTransfer.setDragImage(ghost, w / 2, h / 2);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDropTargetColumnId(null);

    // An item dragged out of the Unsorted panel lands on this board
    const unsortedItemId = e.dataTransfer.getData('application/unsorted-item');
    if (unsortedItemId) {
      if (sharedBoardMode) return;
      if (!boardLoaded || !unsortedLoaded) return;
      const item = unsortedItems.find(i => i.id === unsortedItemId);
      if (!item) return;
      const { x: worldX, y: worldY } = toWorld(e);
      setUnsortedItems(prev => prev.filter(i => i.id !== unsortedItemId));

      // Dropping onto a column absorbs it as a card, like the sidebar tools
      if (item.type !== 'column') {
        const targetColumn = findItemAt(worldX, worldY, i => i.type === 'column');
        if (targetColumn) {
          const newCard = { id: item.id, type: item.type, data: item.data };
          setItems(prev => prev.map(i => i.id === targetColumn.id ? { ...i, data: { ...i.data, cards: [...(i.data.cards || []), newCard] } } : i));
          setSelectedItemIds([targetColumn.id]);
          return;
        }
      }

      const { w, h } = getItemSize(item);
      setItems(prev => [...prev, { ...item, x: snapToGrid(worldX - w / 2), y: snapToGrid(worldY - h / 2) }]);
      setSelectedItemIds([item.id]);
      return;
    }

    const dragType = e.dataTransfer.getData('application/board-item');
    if (!dragType) return;
    const dropSpec = resolveDropSpec(dragType);
    const type = dropSpec.type;
    if (!toolRegistry[type]) return;

    const tool = toolRegistry[type];
    const initialData = { ...tool.getInitialData(), ...dropSpec.dataOverrides };

    const { w: itemWidth, h: itemHeight } = getItemSize({ data: initialData });

    const { x: worldX, y: worldY } = toWorld(e);

    if (type === 'arrow') {
      const halfLength = gridSize * 2.5;
      const arrowId = createId();
      setDrawingMode(null);
      setItems(prev => [...prev, {
        id: arrowId,
        type: 'arrow',
        x: 0,
        y: 0,
        data: {
          startId: null,
          startPoint: { x: worldX - halfLength, y: worldY },
          endId: null,
          endPoint: { x: worldX + halfLength, y: worldY },
          cpOffset: { x: 0, y: 0 }
        }
      }]);
      setSelectedItemIds([arrowId]);
      return;
    }

    // Dropping a sidebar tool onto a column adds it as a card instead
    if (type !== 'column') {
      const targetColumn = findItemAt(worldX, worldY, i => i.type === 'column');
      if (targetColumn) {
        const newCard = { id: createId(), type, data: { ...initialData, createdAt: Date.now() } };
        setItems(prev => prev.map(i => i.id === targetColumn.id ? { ...i, data: { ...i.data, cards: [...(i.data.cards || []), newCard] } } : i));
        setSelectedItemIds([targetColumn.id]);
        return;
      }
    }

    let rawX = snapToGrid(worldX - itemWidth / 2);
    let rawY = snapToGrid(worldY - itemHeight / 2);

    const newItem = { id: createId(), type: type, x: rawX, y: rawY, data: { ...initialData, createdAt: Date.now() } };
    setItems(prev => [...prev, newItem]);
    setSelectedItemIds([newItem.id]);
    // A freshly pulled-out card is ready for typing as soon as it lands.
    // Arrow/drawing tools have no text editor; every concrete sidebar card
    // does (note, link, to-do, board and column).
    setEditingItemId(newItem.id);
  };

  const handleDoubleClick = (e) => {
    if (drawingMode) return;
    if (e.button !== 0) return;

    const { x: worldX, y: worldY } = toWorld(e);

    const noteTool = toolRegistry['note'];
    if (!noteTool) return;
    const initialData = noteTool.getInitialData();
    const { w: itemWidth, h: itemHeight } = getItemSize({ data: initialData });

    const targetX = snapToGrid(worldX - itemWidth / 2);
    const targetY = snapToGrid(worldY - itemHeight / 2);

    const newNoteId = createId();
    const newNote = {
      id: newNoteId,
      type: 'note',
      x: targetX,
      y: targetY,
      data: { ...initialData, createdAt: Date.now() }
    };

    setItems(prev => [...prev, newNote]);
    setSelectedItemIds([newNoteId]);
    setEditingItemId(newNoteId);
  };

  const setBoardBackgroundColor = (color) => {
    saveCanvasSettings({ ...canvasSettings, boardBackgroundColor: color });
  };

  const toggleDotGrid = () => {
    saveCanvasSettings({
      ...canvasSettings,
      gridStyle: canvasSettings.gridStyle === 'dots' ? 'none' : 'dots'
    });
  };

  const contextItem = contextMenu.itemId
    ? (contextMenu.columnId
      ? items.find(item => item.id === contextMenu.columnId)?.data?.cards?.find(card => card.id === contextMenu.itemId)
      : items.find(item => item.id === contextMenu.itemId))
    : null;

  // Items being click-dragged float above column cards so the drop target stays visible
  const draggedIds = dragState.current?.type === 'drag'
    ? new Set(dragState.current.items.map(d => d.id))
    : null;

  // ── Auth gates ─────────────────────────────────────────────────────────
  if (authState === null) {
    // Still checking session — show a minimal centered spinner
    return authSpinner;
  }

  if (authState === false) {
    if (registrationAllowed === null) return authSpinner;
    return (
      <Suspense fallback={authSpinner}>
        {unauthPath === '/' ? (
          <LandingPage
            onNavigate={(path) => {
              window.history.pushState({}, '', path);
              setUnauthPath(path);
            }}
          />
        ) : (
          <LoginPage registrationAllowed={registrationAllowed} onLogin={(user) => setAuthState(user)} />
        )}
      </Suspense>
    );
  }

  return (
    // Key on username: if the logged-in user ever changes, React fully re-mounts
    // this tree, clearing all stale board state from the previous account.
    <div key={authState.username} className="flex flex-col h-screen w-full overflow-hidden font-sans relative selection:bg-blue-500/30" style={{ backgroundColor: 'var(--mila-page-bg)', color: 'var(--mila-text-primary)' }}>

      {drawingMode && !isReadOnly && (
        <DrawingToolbar
          drawingMode={drawingMode}
          setDrawingMode={setDrawingMode}
          brushSettings={brushSettings}
          setBrushSettings={setBrushSettings}
          getAdaptiveColor={adapt}
          onDiscard={discardDrawing}
          onSave={saveDrawing}
        />
      )}

      {/* OFF-SCREEN GHOST RENDERER FOR DRAG PREVIEWS */}
      <div className="absolute top-[-9999px] left-[-9999px] pointer-events-none">
        {tools.map(tool => {
          const mockItem = { data: tool.getInitialData() };
          return <div id={`ghost-${tool.type}`} key={tool.type} className="opacity-70 scale-100">{tool.render(mockItem, { isSelected: false, isEditing: false })}</div>;
        })}
        <div id="ghost-arrow" className="opacity-70">
          <svg width="160" height="32" viewBox="0 0 160 32">
            <defs>
              <marker id="ghost-arrowhead" markerWidth="10" markerHeight="7" refX="9" refY="3.5" orient="auto">
                <polygon points="0 0, 10 3.5, 0 7" fill="#94a3b8" />
              </marker>
            </defs>
            <path d="M 16 16 L 144 16" fill="none" stroke="#94a3b8" strokeWidth="2" markerEnd="url(#ghost-arrowhead)" />
          </svg>
        </div>
      </div>

      <TopBar
        breadcrumbs={breadcrumbs}
        saveStatus={boardSaveStatus === 'conflict' || unsortedSaveStatus === 'conflict'
          ? 'conflict'
          : boardSaveStatus === 'error' || unsortedSaveStatus === 'error'
          ? 'error'
          : boardSaveStatus === 'saving' || unsortedSaveStatus === 'saving' ? 'saving' : 'saved'}
        onOpenBoard={sharedBoardMode ? (boardId) => { if (boardId === 'home') { setSharedBoardMode(false); window.history.pushState({}, '', getBoardPathForId('home', undefined, homeBoardId)); setCurrentBoardId('home'); } else openBoard(boardId); } : openBoard}
        isAccountMenuOpen={isAccountMenuOpen}
        onToggleAccountMenu={() => setIsAccountMenuOpen(prev => !prev)}
        showUndoRedo={!isReadOnly && userSettings.undoRedoArrows !== false}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={handleUndo}
        onRedo={handleRedo}
        conflictMessage={operationCoordinator.error || (operationCoordinator.status === 'conflict' ? 'Your changes are saved locally until you resolve this conflict.' : '')}
        onExportRecovery={() => operationCoordinator.exportRecovery?.()}
        onDiscardAndReload={() => {
          if (window.confirm('Discard unsaved work and reload saved boards?')) operationCoordinator.discardAndReload?.();
        }}
        onRefresh={handleRefresh}
        refreshBusy={refreshBusy}
        refreshMessage={refreshMessage}
        onOpenSearch={() => setIsSearchOpen(true)}
        onShare={!sharingEnabled || sharedBoardMode || accessRole !== 'owner' || currentBoardId === 'home' || currentBoardId === homeBoardId || currentBoardId === 'unsorted' ? null : () => { setSharingModalMode('share'); setSharedModalOpen(true); }}
        onOpenShared={() => { setSharingModalMode('shared'); setSharedModalOpen(true); }}
      />
      {isReadOnly && <div className="absolute left-1/2 top-[40px] z-10 -translate-x-1/2 rounded-full bg-slate-800/80 px-4 py-1 text-xs text-white">Viewing shared board · read only</div>}
      {Object.keys(presence || {}).length > 0 && (
        <div className="absolute right-3 top-[42px] z-10 rounded-full px-3 py-1 text-[11px] shadow" style={{ backgroundColor: 'var(--mila-surface)', color: 'var(--mila-text)' }} title="People viewing this board">
          {new Set(Object.values(presence).map(member => member.userId)).size} online
        </div>
      )}
      {isReadOnly && loadError && <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/20"><div className="rounded-lg p-6 text-center shadow-xl" style={{ backgroundColor: 'var(--mila-surface)' }}><p className="font-semibold">This shared board is no longer available.</p><p className="mt-2 text-sm opacity-70">Access may have been removed.</p><button className="mt-4 rounded bg-orange-500 px-4 py-2 text-sm text-white" onClick={() => { setSharedBoardMode(false); window.history.pushState({}, '', getBoardPathForId('home', undefined, homeBoardId)); setCurrentBoardId('home'); }}>Go to Home</button></div></div>}

      {isSearchOpen && (
        <SearchPalette items={items} onClose={() => setIsSearchOpen(false)} onChoose={chooseSearchResult} />
      )}

      {isAccountMenuOpen && (
        <AccountMenu
          userSettings={userSettings}
          username={authState?.username}
          accountName={accountName}
          accountEmail={authState?.email}
          onOpenSettings={openSettings}
          onLogout={logout}
          onClose={() => setIsAccountMenuOpen(false)}
        />
      )}

      {sharedModalOpen && <SharingModal boardId={isReadOnly || sharingModalMode !== 'share' ? null : currentBoardId} boardTitle={breadcrumbs[breadcrumbs.length - 1]?.title} notice={inviteNotice} initialTab={sharingModalMode === 'share' ? 'share' : 'shared'} onClose={() => { setSharedModalOpen(false); setInviteNotice(''); }} onOpenShared={(id) => { const path = getSharedBoardPath(id); window.history.pushState({}, '', path); setSharedBoardMode(true); setCurrentBoardId(id); }} />}

      {/* MAIN CONTAINER */}
      <div className="flex-1 min-h-0 flex flex-row overflow-hidden relative" style={{ backgroundColor: boardBackgroundColor }}>
        {isMoreToolbarOpen && (
          <div className="fixed inset-0 z-[19]" onPointerDown={() => setIsMoreToolbarOpen(false)} />
        )}

        {!isReadOnly && <Sidebar
          disabled={isReadOnly}
          onToolDragStart={handleDragStart}
          onStartDrawing={isReadOnly ? () => {} : startDrawing}
          isMoreToolbarOpen={isMoreToolbarOpen}
          onToggleMoreToolbar={() => setIsMoreToolbarOpen(prev => !prev)}
          onCloseMoreToolbar={() => setIsMoreToolbarOpen(false)}
          selectedCount={selectedItemIds.length}
          isDraggingOverTrash={isDraggingOverTrash}
          onTrashClick={() => {
            if (isReadOnly) return;
            if (selectedItemIds.length > 0) deleteItems(selectedItemIds);
          }}
          onPointerDown={() => { if (contextMenu.visible) closeContextMenu(); }}
        />}

        <BoardCanvas
          boardRef={boardRef}
          transform={transform}
          items={items}
          gridSize={gridSize}
          gridStyle={canvasSettings.gridStyle}
          boardBackgroundColor={boardBackgroundColor}
          cursorMode={cursorMode}
          selectedIdSet={selectedIdSet}
          nestedSelection={nestedSelection}
          editingItemId={editingItemId}
          dropTargetColumnId={dropTargetColumnId}
          draggedIds={draggedIds}
          drawingMode={drawingMode}
          brushSettings={brushSettings}
          adapt={adapt}
          theme={theme}
          childCounts={childCounts}
          selectionBox={selectionBox}
          liveLinkRef={liveLinkRef}
          liveStrokeRef={liveStrokeRef}
          onWheel={handleWheel}
          onPointerDown={handlePointerDown}
          onPointerMove={handleLivePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handleLivePointerLeave}
          onDragOver={isReadOnly ? undefined : (e) => {
            e.preventDefault();
            // Highlight the column under a sidebar-tool drag too
            const { x: worldX, y: worldY } = toWorld(e);
            const hoverColumn = findItemAt(worldX, worldY, i => i.type === 'column');
            setDropTargetColumnId(hoverColumn ? hoverColumn.id : null);
          }}
          onDragLeave={isReadOnly ? undefined : () => setDropTargetColumnId(null)}
          onDrop={isReadOnly ? undefined : handleDrop}
          onDoubleClick={isReadOnly ? undefined : handleDoubleClick}
          onContextMenu={isReadOnly ? undefined : (e) => {
            e.preventDefault();
            if (drawingMode) return;
            setNestedSelection(null);
            setContextMenu({ visible: true, x: e.clientX, y: e.clientY, itemId: null, columnId: null });
          }}
          onItemPointerDown={isReadOnly ? () => {} : handleItemPointerDown}
          onShowContextMenu={isReadOnly ? () => {} : showItemContextMenu}
          onShowCardContextMenu={isReadOnly ? () => {} : showCardContextMenu}
          setNestedSelection={setNestedSelection}
          setEditingItem={isReadOnly ? () => {} : setEditingItemId}
          setDrawingMode={isReadOnly ? () => {} : setDrawingMode}
          updateItemData={isReadOnly ? () => {} : updateItemData}
          openBoard={openBoard}
          onResizeStart={isReadOnly ? () => {} : handleResizePointerDown}
          onLinkStart={isReadOnly ? () => {} : handleLinkPointerDown}
          onCardDragStart={isReadOnly ? () => {} : handleCardPointerDown}
          onArrowCurveStart={isReadOnly ? () => {} : handleArrowCurvePointerDown}
          onArrowAnchorStart={isReadOnly ? () => {} : handleArrowAnchorPointerDown}
          onArrowMoveStart={isReadOnly ? () => {} : handleArrowMovePointerDown}
          presence={presence}
          readOnly={isReadOnly}
        />

        {/* Hidden if someone hand-navigates to /unsorted — the canvas and the
            panel would otherwise be two diverging copies of the same board */}
        {!sharedBoardMode && currentBoardId !== 'unsorted' && (
          <UnsortedPanel
            isOpen={isUnsortedOpen}
            onOpen={() => setIsUnsortedOpen(true)}
            onClose={() => setIsUnsortedOpen(false)}
            items={unsortedItems}
            childCounts={unsortedChildCounts}
            isDraggingOver={isDraggingOverUnsorted}
            openBoard={openBoard}
            theme={theme}
          />
        )}
      </div>

      {contextMenu.visible && !isReadOnly && (
        <BoardContextMenu
          contextMenu={contextMenu}
          contextItem={contextItem}
          boardBackgroundColor={boardBackgroundColor}
          gridStyle={canvasSettings.gridStyle}
          userSettings={userSettings}
          onClose={closeContextMenu}
          onUndo={() => { handleUndo(); closeContextMenu(); }}
          canUndo={canUndo}
          onUpdateItemData={updateItemData}
          onSendToFront={sendSelectionToFront}
          onSendToBack={sendSelectionToBack}
          onDuplicate={duplicateSelection}
          onDelete={contextMenu.columnId
            ? () => { deleteNestedCard({ columnId: contextMenu.columnId, cardId: contextMenu.itemId }); closeContextMenu(); }
            : deleteSelection}
          onSelectAll={selectAllItems}
          onCreateItem={createFromContextMenu}
          onSetBoardBackground={setBoardBackgroundColor}
          onToggleDotGrid={toggleDotGrid}
          onOpenInNewTab={openBoardInNewTab}
          onCopy={copySelection}
          onCut={cutSelection}
          onRename={renameItem}
          onToggleLock={toggleLockSelection}
          onGroupIntoColumn={groupSelectionIntoColumn}
          onCreateShortcut={createShortcut}
        />
      )}

      {/* Settings Modal Overlay */}
      {isSettingsOpen && (
        <Suspense fallback={null}>
          <SettingsModal
            isOpen={isSettingsOpen}
            onClose={closeSettings}
            activeTab={settingsTab}
            onChangeActiveTab={changeSettingsTab}
            userSettings={userSettings}
            accountName={accountName}
            accountEmail={authState?.email}
            onUpdateAccount={updateAccount}
            onDeleteAccount={deleteAccount}
            onSaveUserSettings={saveUserSettings}
            canvasSettings={canvasSettings}
            onSaveCanvasSettings={saveCanvasSettings}
            items={items}
            setItems={setItems}
            boardTitle={breadcrumbs[breadcrumbs.length - 1]?.title}
            themeMode={themeMode}
            onChangeThemeMode={setThemeMode}
          />
        </Suspense>
      )}

    </div>
  );
}
