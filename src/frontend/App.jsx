import React, { useState, useRef, useEffect, useCallback, useReducer } from 'react';
import { Folder, Gamepad2, LayoutTemplate, Loader2, PenSquare } from 'lucide-react';
import SettingsModal from './components/SettingsModal.jsx';
import LoginPage from './components/LoginPage.jsx';
import TopBar from './components/TopBar.jsx';
import AccountMenu from './components/AccountMenu.jsx';
import Sidebar from './components/Sidebar.jsx';
import DrawingToolbar from './components/DrawingToolbar.jsx';
import BoardContextMenu from './components/BoardContextMenu.jsx';
import { useAuth } from './hooks/useAuth.js';
import { useTheme } from './hooks/useTheme.js';
import { useBoardData } from './hooks/useBoardData.js';
import { useLocalStorageState } from './hooks/useLocalStorageState.js';
import { dist2, distToSegmentSquared } from './lib/geometry.js';
import {
  LEGACY_WORKSPACE_PREFIX,
  getBoardIdFromPath,
  getBoardPathForId,
  getSettingsTabFromPath,
  settingsTabToPath
} from './lib/routes.js';
import { tools, toolRegistry, resolveDropSpec } from './tools/registry.jsx';

const keepRenderableArrows = (items) => {
  const itemIds = new Set(items.map((item) => item.id));
  return items.filter((item) => {
    if (item.type !== 'arrow') return true;
    const hasStart = item.data.startId ? itemIds.has(item.data.startId) : Boolean(item.data.startPoint);
    const hasEnd = item.data.endId ? itemIds.has(item.data.endId) : Boolean(item.data.endPoint);
    return hasStart && hasEnd;
  });
};

const MILABOARD_ID_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

const createMilaboardId = (length = 14) => {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => MILABOARD_ID_ALPHABET[byte % MILABOARD_ID_ALPHABET.length]).join('');
};

const boardIconOptions = [
  { value: 'pen', label: 'Sketch', icon: PenSquare },
  { value: 'folder', label: 'Folder', icon: Folder },
  { value: 'layout', label: 'Board', icon: LayoutTemplate },
  { value: 'gamepad', label: 'Game', icon: Gamepad2 }
];
const boardColorOptions = ['#dc9393', '#d15ce7', '#91bfd9', '#f0a08e', '#f59e0b', '#22c55e', '#3b82f6', '#64748b'];

export default function App() {
  const { authState, setAuthState, logout } = useAuth();
  const { theme, themeMode, setThemeMode } = useTheme();
  // Each account has its own public home board id (used in URLs); the server
  // resolves it back to that account's root board.
  const homeBoardId = authState?.homeBoardId;

  const getAdaptiveColor = (c) => {
    if (c === '#334155' || !c) return theme === 'dark' ? '#d4d4d8' : '#334155';
    return c;
  };

  const [transform, setTransform] = useState({ x: 0, y: 0, scale: 1 });
  const [isDraggingOverTrash, setIsDraggingOverTrash] = useState(false);
  const [dropTargetColumnId, setDropTargetColumnId] = useState(null);
  // dragState is a ref, so renders that read it (isBeingDragged) need a kick when a drag ends
  const [, bumpDragRender] = useReducer(c => c + 1, 0);

  // Selection & Interaction States
  const [selectedItemIds, setSelectedItemIds] = useState([]);
  const [selectionBox, setSelectionBox] = useState(null); // Marquee Box
  const [editingItemId, setEditingItemId] = useState(null);

  // Drawing Tool State
  const [drawingMode, setDrawingMode] = useState(null); // null OR { tool: 'pen'|'eraser', itemId, strokes }
  const [brushSettings, setBrushSettings] = useState({ color: '#334155', size: 4 });

  const [cursorMode, setCursorMode] = useState('auto'); // auto, grabbing, nwse-resize, crosshair
  const [contextMenu, setContextMenu] = useState({ visible: false, x: 0, y: 0, itemId: null });
  const [isMoreToolbarOpen, setIsMoreToolbarOpen] = useState(false);
  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false);

  // Settings States
  const [isSettingsOpen, setIsSettingsOpen] = useState(() => Boolean(getSettingsTabFromPath()));
  const [settingsTab, setSettingsTab] = useState(() => getSettingsTabFromPath() || 'account');
  const [userSettings, saveUserSettings] = useLocalStorageState('user_settings', {
    name: 'Milaboard User',
    email: 'user@milaboard.com',
    avatarEmoji: '✨',
    avatarColor: 'linear-gradient(135deg, #6366f1 0%, #a855f7 100%)',
    initials: 'MU'
  });
  const [canvasSettings, saveCanvasSettings] = useLocalStorageState(
    'canvas_settings',
    { snapToGrid: true, gridSize: 24, gridStyle: 'dots', boardBackgroundColor: null },
    (parsed) => {
      // '#292929' was the old hardcoded default that got persisted for everyone;
      // treat it as "follow the theme" so light mode gets a light board
      if (parsed.boardBackgroundColor === '#292929') parsed.boardBackgroundColor = null;
      return parsed;
    }
  );

  const closeContextMenu = () => setContextMenu({ visible: false, x: 0, y: 0, itemId: null });

  const {
    currentBoardId,
    setCurrentBoardId,
    items,
    setItems,
    breadcrumbs,
    childCounts
  } = useBoardData({
    initialBoardId: getBoardIdFromPath(),
    authState,
    onUnauthorized: useCallback(() => setAuthState(false), [setAuthState]),
    onBoardWillLoad: useCallback(() => {
      setSelectedItemIds([]);
      setEditingItemId(null);
      setContextMenu({ visible: false, x: 0, y: 0, itemId: null });
      setTransform({ x: 0, y: 0, scale: 1 });
    }, [])
  });

  const gridSize = canvasSettings.gridSize;

  const snapToGrid = useCallback((value) => {
    if (!canvasSettings.snapToGrid) return value;
    return Math.round(value / gridSize) * gridSize;
  }, [canvasSettings.snapToGrid, gridSize]);

  // Refs
  const boardRef = useRef(null);
  const dragState = useRef(null);
  const clipboardRef = useRef([]);
  const liveStrokeRef = useRef(null);
  const liveLinkRef = useRef(null);
  const livePointsRef = useRef([]);
  const stateRef = useRef({ items, selectedItemIds, drawingMode, gridSize });
  const lastBoardPathRef = useRef(getSettingsTabFromPath() ? null : window.location.pathname);

  // Normalize the URL once the session (and its home board id) is known.
  // Legacy shared-prefix URLs are rewritten to the account's own home path.
  useEffect(() => {
    if (!homeBoardId) return;
    if (getSettingsTabFromPath()) return;
    const currentPath = window.location.pathname;
    const isLegacyPath = currentPath === `${LEGACY_WORKSPACE_PREFIX}/home`
      || currentPath.startsWith(`${LEGACY_WORKSPACE_PREFIX}/boards/`)
      || currentPath.startsWith('/boards/');
    const isBoardSlugPath = /^\/[^/]+\/[^/]+/.test(currentPath) && !currentPath.startsWith('/account/');
    if (!isLegacyPath && isBoardSlugPath) {
      lastBoardPathRef.current = currentPath;
      return;
    }

    const normalizedPath = getBoardPathForId(getBoardIdFromPath(), undefined, homeBoardId);
    lastBoardPathRef.current = normalizedPath;
    window.history.replaceState({}, '', normalizedPath);
  }, [homeBoardId]);

  // Keep refs updated for global hotkeys
  useEffect(() => { stateRef.current = { items, selectedItemIds, drawingMode, gridSize }; }, [items, selectedItemIds, drawingMode, gridSize]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (document.activeElement.tagName === 'TEXTAREA' || document.activeElement.tagName === 'INPUT') return;
      if (stateRef.current.drawingMode) return;

      const { items: currentItems, selectedItemIds: currentSelected, gridSize: currentGridSize } = stateRef.current;

      if (e.key === 'Delete' || e.key === 'Backspace') {
        setItems(prev => {
          const remaining = prev.filter(i => !currentSelected.includes(i.id));
          return keepRenderableArrows(remaining);
        });
        setSelectedItemIds([]);
        setContextMenu({ visible: false, x: 0, y: 0, itemId: null });
      }

      if (e.ctrlKey || e.metaKey) {
        if (e.key === 'c' || e.key === 'C') {
          // Do not natively copy arrow links, just the nodes
          clipboardRef.current = currentItems.filter(i => currentSelected.includes(i.id) && i.type !== 'arrow');
        }
        if (e.key === 'v' || e.key === 'V') {
          if (!clipboardRef.current || clipboardRef.current.length === 0) return;
          const currentSize = currentGridSize || 24;
          setItems(prev => {
            let newItems = [...prev];
            let newIds = [];
            clipboardRef.current.forEach(itemToPaste => {
              const newItem = { ...itemToPaste, id: createMilaboardId() };
              newItem.x = itemToPaste.x + currentSize;
              newItem.y = itemToPaste.y + currentSize;
              newItems.push(newItem);
              newIds.push(newItem.id);
            });
            setSelectedItemIds(newIds);
            return newItems;
          });
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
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
      lastBoardPathRef.current = window.location.pathname === '/' ? getBoardPathForId('home', undefined, homeBoardId) : window.location.pathname;
      setIsSettingsOpen(false);
      setCurrentBoardId(nextBoardId);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [setCurrentBoardId, homeBoardId]);

  const openBoard = useCallback((boardId) => {
    const boardTitle = boardId === 'home'
      ? 'Home'
      : items.find((item) => item.id === boardId && item.type === 'board')?.data?.label
        || breadcrumbs.find((crumb) => crumb.id === boardId)?.title
        || 'Board';
    const nextPath = getBoardPathForId(boardId, boardTitle, homeBoardId);
    lastBoardPathRef.current = nextPath;
    window.history.pushState({}, '', nextPath);
    setIsSettingsOpen(false);
    setCurrentBoardId(boardId);
  }, [items, breadcrumbs, setCurrentBoardId, homeBoardId]);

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
  }, []);

  const changeSettingsTab = useCallback((tab) => {
    const nextPath = settingsTabToPath[tab] || settingsTabToPath.account;
    window.history.pushState({}, '', nextPath);
    setSettingsTab(tab);
  }, []);

  const closeSettings = useCallback(() => {
    window.history.pushState({}, '', lastBoardPathRef.current || getBoardPathForId(currentBoardId, undefined, homeBoardId));
    setIsSettingsOpen(false);
  }, [currentBoardId, homeBoardId]);


  // --- BACKGROUND GRID RENDER LOGIC ---
  const backgroundSize = gridSize * transform.scale;
  const dotSize = Math.max(1, 1.15 * transform.scale);
  const bgOffsetX = transform.x - backgroundSize / 2;
  const bgOffsetY = transform.y - backgroundSize / 2;
  const boardBackgroundColor = canvasSettings.boardBackgroundColor
    ? canvasSettings.boardBackgroundColor
    : (theme === 'light' ? '#e8e8e4' : '#292929');

  // Adaptive grid dot color — uses the CSS variable so it flips with the theme
  const gridDotColor = 'var(--mila-grid-dot-color)';

  // Dynamic background style based on preferences
  let gridBackgroundImage = 'none';
  if (canvasSettings.gridStyle === 'dots') {
    gridBackgroundImage = `radial-gradient(circle, ${gridDotColor} ${dotSize}px, transparent ${dotSize}px)`;
  } else if (canvasSettings.gridStyle === 'lines') {
    gridBackgroundImage = `
      linear-gradient(to right, ${gridDotColor} 1px, transparent 1px),
      linear-gradient(to bottom, ${gridDotColor} 1px, transparent 1px)
    `;
  }

  // --- INFINITE CANVAS ZOOM ---
  const handleWheel = useCallback((e) => {
    if (e.ctrlKey || e.metaKey) return;
    e.preventDefault();

    const zoomSensitivity = 0.003;
    const delta = e.deltaY * -zoomSensitivity;

    setTransform(prev => {
      const newScale = Math.min(Math.max(0.1, prev.scale + delta), 4);
      if (!boardRef.current) return prev;
      const rect = boardRef.current.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;

      const scaleRatio = newScale / prev.scale;
      return { scale: newScale, x: mouseX - (mouseX - prev.x) * scaleRatio, y: mouseY - (mouseY - prev.y) * scaleRatio };
    });
  }, []);

  useEffect(() => {
    const boardEl = boardRef.current;
    if (boardEl) {
      const preventMiddleScroll = (e) => {
        if (e.button === 1) {
          e.preventDefault();
        }
      };
      boardEl.addEventListener('mousedown', preventMiddleScroll);
      boardEl.addEventListener('wheel', handleWheel, { passive: false });
      return () => {
        boardEl.removeEventListener('mousedown', preventMiddleScroll);
        boardEl.removeEventListener('wheel', handleWheel);
      };
    }
  }, [handleWheel]);


  // --- DRAWING TOOL UTILS ---
  const eraseStrokesAt = (worldX, worldY) => {
    setDrawingMode(prev => {
      if (!prev) return prev;
      const ERASER_RADIUS_SQ = 150;

      const newStrokes = prev.strokes.filter(stroke => {
        if (stroke.points.length === 1) {
          return dist2({x: worldX, y: worldY}, stroke.points[0]) >= ERASER_RADIUS_SQ;
        }
        for (let i = 0; i < stroke.points.length - 1; i++) {
          if (distToSegmentSquared({x: worldX, y: worldY}, stroke.points[i], stroke.points[i+1]) < ERASER_RADIUS_SQ) {
            return false;
          }
        }
        return true;
      });
      return { ...prev, strokes: newStrokes };
    });
  };

  const startDrawing = () => setDrawingMode({ tool: 'pen', itemId: null, strokes: [] });
  const discardDrawing = () => { setDrawingMode(null); };

  const saveDrawing = () => {
    if (!drawingMode) return;

    if (drawingMode.strokes.length === 0) {
      if (drawingMode.itemId) {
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

      if (drawingMode.itemId) {
        setItems(prev => prev.map(i => i.id === drawingMode.itemId ? {
          ...i, x: minX, y: minY, data: { ...i.data, strokes: normalizedStrokes, width: w, height: h, originalWidth: w, originalHeight: h }
        } : i));
      } else {
        const newItem = {
          id: createMilaboardId(), type: 'draw', x: minX, y: minY,
          data: { strokes: normalizedStrokes, width: w, height: h, originalWidth: w, originalHeight: h }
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
  }, [drawingMode, items]);


  // --- POINTER INTERACTIONS ---
  const handlePointerDown = (e) => {
    if (e.button !== 0 && e.button !== 1) return;

    const rect = boardRef.current.getBoundingClientRect();
    const worldX = (e.clientX - rect.left - transform.x) / transform.scale;
    const worldY = (e.clientY - rect.top - transform.y) / transform.scale;

    if (drawingMode) {
      if (e.button !== 0) return;
      e.stopPropagation();
      if (drawingMode.tool === 'pen') {
        livePointsRef.current = [{x: worldX, y: worldY}];
        if (liveStrokeRef.current) liveStrokeRef.current.setAttribute('points', `${worldX},${worldY}`);
        dragState.current = { type: 'drawing' };
      } else if (drawingMode.tool === 'eraser') {
        dragState.current = { type: 'erasing' };
        eraseStrokesAt(worldX, worldY);
      }
      return;
    }

    if (e.button === 1) {
      e.preventDefault();
      dragState.current = { type: 'pan', startX: e.clientX, startY: e.clientY };
      setCursorMode('grabbing');
      return;
    }

    setSelectedItemIds([]);
    setEditingItemId(null);
    if (contextMenu.visible) setContextMenu({ ...contextMenu, visible: false });

    setSelectionBox({ startX: worldX, startY: worldY, endX: worldX, endY: worldY });
    dragState.current = { type: 'marquee', startX: worldX, startY: worldY };
  };

  const handleItemPointerDown = (e, item) => {
    if (e.button !== 0 || drawingMode) return;
    e.stopPropagation();
    if (contextMenu.visible) setContextMenu({ ...contextMenu, visible: false });

    let dragIds = selectedItemIds;
    if (e.shiftKey) {
      if (dragIds.includes(item.id)) {
        dragIds = dragIds.filter(i => i !== item.id);
        setSelectedItemIds(dragIds);
        return;
      } else {
        dragIds = [...dragIds, item.id];
        setSelectedItemIds(dragIds);
      }
    } else if (!dragIds.includes(item.id)) {
      dragIds = [item.id];
      setSelectedItemIds(dragIds);
    }

    const draggedItemsData = items
      .filter(i => dragIds.includes(i.id))
      .map(i => ({ id: i.id, startX: i.x, startY: i.y, width: i.data.width || gridSize * 5, height: i.data.height || gridSize * 5 }));

    dragState.current = {
      type: 'drag',
      startX: e.clientX,
      startY: e.clientY,
      items: draggedItemsData,
      hasDuplicated: false
    };
  };

  // Picking up a card inside a column: becomes a real drag once the pointer moves
  const handleCardPointerDown = (e, columnItem, card) => {
    if (e.button !== 0 || drawingMode) return;
    e.stopPropagation();
    if (contextMenu.visible) setContextMenu({ ...contextMenu, visible: false });
    dragState.current = { type: 'card_pickup', columnId: columnItem.id, card, startX: e.clientX, startY: e.clientY };
  };

  const handleResizePointerDown = (e, item) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    dragState.current = {
      type: 'resize',
      itemId: item.id,
      startX: e.clientX,
      startY: e.clientY,
      startWidth: item.data.width || 288,
      startHeight: item.data.height || 96
    };
    setCursorMode('nwse-resize');
  };

  const handleLinkPointerDown = (e, item) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    dragState.current = { type: 'linking', startItemId: item.id, pointerId: e.pointerId };
    try {
      boardRef.current?.setPointerCapture(e.pointerId);
    } catch {
      // The link drag still works through normal bubbling if pointer capture is unavailable.
    }

    const cx = item.x + (item.data.width || gridSize * 5) / 2;
    const cy = item.y + (item.data.height || gridSize * 5) / 2;
    const rect = boardRef.current.getBoundingClientRect();
    const worldX = (e.clientX - rect.left - transform.x) / transform.scale;
    const worldY = (e.clientY - rect.top - transform.y) / transform.scale;

    if (liveLinkRef.current) liveLinkRef.current.setAttribute('d', `M ${cx},${cy} L ${worldX},${worldY}`);
  };

  const handleArrowCurvePointerDown = (e, item) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    dragState.current = { type: 'curve_arrow', itemId: item.id, startX: e.clientX, startY: e.clientY };
  };

  const handleArrowAnchorPointerDown = (e, item, anchor) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    setSelectedItemIds([item.id]);
    dragState.current = { type: 'anchor_arrow', itemId: item.id, anchor, pointerId: e.pointerId };
    try {
      boardRef.current?.setPointerCapture(e.pointerId);
    } catch {
      // Endpoint dragging continues through the board/window handlers without capture.
    }
  };

  const handleArrowMovePointerDown = (e, item) => {
    if (e.button !== 0) return;
    if (item.data.startId || item.data.endId || !item.data.startPoint || !item.data.endPoint) return;
    e.stopPropagation();
    setSelectedItemIds([item.id]);
    dragState.current = {
      type: 'move_arrow',
      itemId: item.id,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startPoint: item.data.startPoint,
      endPoint: item.data.endPoint
    };
    try {
      boardRef.current?.setPointerCapture(e.pointerId);
    } catch {
      // Whole-line dragging continues through the board/window handlers without capture.
    }
  };

  const handlePointerMove = (e) => {
    const activeDrag = dragState.current;
    if (!activeDrag) return;

    const dxWorld = (e.clientX - activeDrag.startX) / transform.scale;
    const dyWorld = (e.clientY - activeDrag.startY) / transform.scale;
    const rect = boardRef.current.getBoundingClientRect();
    const worldX = (e.clientX - rect.left - transform.x) / transform.scale;
    const worldY = (e.clientY - rect.top - transform.y) / transform.scale;

    if (activeDrag.type === 'drawing') {
      livePointsRef.current.push({ x: worldX, y: worldY });
      if (liveStrokeRef.current) liveStrokeRef.current.setAttribute('points', livePointsRef.current.map(p => `${p.x},${p.y}`).join(' '));
      return;
    } else if (activeDrag.type === 'erasing') {
      eraseStrokesAt(worldX, worldY);
      return;
    }

    if (activeDrag.type === 'card_pickup') {
      // Small threshold so a click (to edit) doesn't yank the card out
      if (Math.abs(e.clientX - activeDrag.startX) + Math.abs(e.clientY - activeDrag.startY) < 6) return;
      const card = activeDrag.card;
      const type = card.type || 'note';
      const data = card.data || { text: card.text || '', width: 288, height: 96 };
      const w = data.width || gridSize * 5;
      const h = data.height || gridSize * 5;
      const x = worldX - w / 2;
      const y = worldY - h / 2;
      setItems(prev => prev
        .map(i => i.id === activeDrag.columnId ? { ...i, data: { ...i.data, cards: (i.data.cards || []).filter(c => c.id !== card.id) } } : i)
        .concat([{ id: card.id, type, x, y, data }]));
      setSelectedItemIds([card.id]);
      dragState.current = {
        type: 'drag',
        startX: e.clientX,
        startY: e.clientY,
        items: [{ id: card.id, startX: x, startY: y, width: w, height: h }],
        hasDuplicated: false
      };
      return;
    }

    if (activeDrag.type === 'marquee') {
      setSelectionBox(prev => ({ ...prev, endX: worldX, endY: worldY }));
      const minX = Math.min(activeDrag.startX, worldX);
      const maxX = Math.max(activeDrag.startX, worldX);
      const minY = Math.min(activeDrag.startY, worldY);
      const maxY = Math.max(activeDrag.startY, worldY);

      const newSelectedIds = items.filter(item => {
        const w = item.data.width || gridSize;
        const h = item.data.height || gridSize;
        return !(item.x > maxX || item.x + w < minX || item.y > maxY || item.y + h < minY);
      }).map(i => i.id);

      setSelectedItemIds(newSelectedIds);
      return;
    }

    if (activeDrag.type === 'linking') {
      if (liveLinkRef.current) {
        const startItem = items.find(i => i.id === activeDrag.startItemId);
        if (startItem) {
          const cx = startItem.x + (startItem.data.width || gridSize * 5) / 2;
          const cy = startItem.y + (startItem.data.height || gridSize * 5) / 2;
          liveLinkRef.current.setAttribute('d', `M ${cx},${cy} L ${worldX},${worldY}`);
        }
      }
      return;
    }

    if (activeDrag.type === 'curve_arrow') {
      setItems(prev => prev.map(item => {
        if (item.id === activeDrag.itemId) {
          return { ...item, data: { ...item.data, cpOffset: { x: item.data.cpOffset.x + dxWorld * 2, y: item.data.cpOffset.y + dyWorld * 2 } } };
        }
        return item;
      }));
      dragState.current.startX = e.clientX;
      dragState.current.startY = e.clientY;
      return;
    }

    if (activeDrag.type === 'anchor_arrow') {
      setItems(prev => prev.map(item => {
        if (item.id !== activeDrag.itemId) return item;
        const point = { x: worldX, y: worldY };
        return {
          ...item,
          data: activeDrag.anchor === 'start'
            ? { ...item.data, startId: null, startPoint: point }
            : { ...item.data, endId: null, endPoint: point }
        };
      }));
      return;
    }

    if (activeDrag.type === 'move_arrow') {
      setItems(prev => prev.map(item => {
        if (item.id !== activeDrag.itemId) return item;
        return {
          ...item,
          data: {
            ...item.data,
            startPoint: { x: activeDrag.startPoint.x + dxWorld, y: activeDrag.startPoint.y + dyWorld },
            endPoint: { x: activeDrag.endPoint.x + dxWorld, y: activeDrag.endPoint.y + dyWorld }
          }
        };
      }));
      return;
    }

    if (activeDrag.type === 'pan') {
      const dx = e.clientX - activeDrag.startX;
      const dy = e.clientY - activeDrag.startY;
      setTransform(prev => ({ ...prev, x: prev.x + dx, y: prev.y + dy }));
      dragState.current.startX = e.clientX;
      dragState.current.startY = e.clientY;

    } else if (activeDrag.type === 'drag') {
      const trashEl = document.getElementById('sidebar-trash');
      if (trashEl) {
        const rect = trashEl.getBoundingClientRect();
        const isOver = e.clientX >= rect.left && e.clientX <= rect.right &&
                       e.clientY >= rect.top && e.clientY <= rect.bottom;
        setIsDraggingOverTrash(isOver);
      }

      // Highlight the column under the pointer that would absorb the dragged cards
      const draggedIds = new Set(activeDrag.items.map(d => d.id));
      const hasAbsorbable = items.some(i => draggedIds.has(i.id) && i.type !== 'column' && i.type !== 'arrow');
      const hoverColumn = hasAbsorbable && items.slice().reverse().find(i => {
        if (i.type !== 'column' || draggedIds.has(i.id)) return false;
        const w = i.data.width || gridSize * 5;
        const h = i.data.height || gridSize * 5;
        return worldX >= i.x && worldX <= i.x + w && worldY >= i.y && worldY <= i.y + h;
      });
      setDropTargetColumnId(hoverColumn ? hoverColumn.id : null);

      setItems(prev => {
        let newItems = [...prev];
        let newDragItems = [];

        if (e.altKey && !activeDrag.hasDuplicated) {
          activeDrag.hasDuplicated = true;
          let newSelectedIds = [];
          activeDrag.items.forEach(dragItemInfo => {
             const originalItem = newItems.find(i => i.id === dragItemInfo.id);
             if (!originalItem) return;
             const duplicateId = createMilaboardId();
             const duplicateItem = { ...originalItem, id: duplicateId };
             newItems.push(duplicateItem);
             newSelectedIds.push(duplicateId);
             newDragItems.push({ ...dragItemInfo, id: duplicateId });
          });
          activeDrag.items = newDragItems;
          setSelectedItemIds(newSelectedIds);
        }

        activeDrag.items.forEach(dragItemInfo => {
          const targetX = snapToGrid(dragItemInfo.startX + dxWorld);
          const targetY = snapToGrid(dragItemInfo.startY + dyWorld);
          const currentItemIndex = newItems.findIndex(i => i.id === dragItemInfo.id);
          if (currentItemIndex === -1) return;
          newItems[currentItemIndex] = { ...newItems[currentItemIndex], x: targetX, y: targetY };
        });

        return newItems;
      });

    } else if (activeDrag.type === 'resize') {
      setItems(prev => {
        const currentItem = prev.find(i => i.id === activeDrag.itemId);
        if (!currentItem) return prev;

        let newWidth = Math.max(gridSize * 3, snapToGrid(activeDrag.startWidth + dxWorld));
        let newHeight = Math.max(gridSize * 2, snapToGrid(activeDrag.startHeight + dyWorld));

        // Columns grow with their content; only the width is resizable
        if (currentItem.type === 'column') {
          newHeight = currentItem.data.height;
        }

        if (currentItem.type === 'draw') {
          const ratio = activeDrag.startWidth / activeDrag.startHeight;
          const mouseWidth = activeDrag.startWidth + dxWorld;
          const mouseHeight = activeDrag.startHeight + dyWorld;
          if (mouseWidth / ratio > mouseHeight) {
            newWidth = Math.max(gridSize * 2, snapToGrid(mouseWidth));
            newHeight = newWidth / ratio;
          } else {
            newHeight = Math.max(gridSize * 2, snapToGrid(mouseHeight));
            newWidth = newHeight * ratio;
          }
        }

        if (currentItem.data.width !== newWidth || currentItem.data.height !== newHeight) {
          return prev.map(item => item.id === activeDrag.itemId ? { ...item, data: { ...item.data, width: newWidth, height: newHeight } } : item);
        }
        return prev;
      });
    }
  };

  const handlePointerUp = (e) => {
    const activeDrag = dragState.current;

    if (activeDrag?.type === 'drag' && isDraggingOverTrash) {
      setItems(prev => {
        const remaining = prev.filter(i => !selectedItemIds.includes(i.id));
        return keepRenderableArrows(remaining);
      });
      setSelectedItemIds([]);
      setIsDraggingOverTrash(false);
      setDropTargetColumnId(null);
      dragState.current = null;
      setSelectionBox(null);
      setCursorMode('auto');
      return;
    }

    // Dropping cards onto a column absorbs them
    if (activeDrag?.type === 'drag') {
      const rect = boardRef.current.getBoundingClientRect();
      const worldX = (e.clientX - rect.left - transform.x) / transform.scale;
      const worldY = (e.clientY - rect.top - transform.y) / transform.scale;

      const draggedIds = new Set(activeDrag.items.map(i => i.id));
      // Any card type can live in a column except columns themselves and arrows
      const absorbable = items.filter(i => draggedIds.has(i.id) && i.type !== 'column' && i.type !== 'arrow');

      const targetColumn = absorbable.length > 0 && items.slice().reverse().find(i => {
        if (i.type !== 'column' || draggedIds.has(i.id)) return false;
        const w = i.data.width || gridSize * 5;
        const h = i.data.height || gridSize * 5;
        return worldX >= i.x && worldX <= i.x + w && worldY >= i.y && worldY <= i.y + h;
      });

      if (targetColumn) {
        const absorbedIds = new Set(absorbable.map(n => n.id));
        // Keep the original ids so nested boards retain their children
        const newCards = absorbable.map(n => ({ id: n.id, type: n.type, data: n.data }));
        setItems(prev => {
          const remaining = prev
            .filter(i => !absorbedIds.has(i.id))
            .map(i => i.id === targetColumn.id ? { ...i, data: { ...i.data, cards: [...(i.data.cards || []), ...newCards] } } : i);
          return keepRenderableArrows(remaining);
        });
        setSelectedItemIds([targetColumn.id]);
      }
    }

    if (activeDrag?.type === 'linking') {
      const rect = boardRef.current.getBoundingClientRect();
      const worldX = (e.clientX - rect.left - transform.x) / transform.scale;
      const worldY = (e.clientY - rect.top - transform.y) / transform.scale;

      const targetItem = items.slice().reverse().find(i => {
        if (i.id === activeDrag.startItemId) return false;
        if (i.type === 'arrow') return false;
        const w = i.data.width || gridSize * 5;
        const h = i.data.height || gridSize * 5;
        return worldX >= i.x && worldX <= i.x + w && worldY >= i.y && worldY <= i.y + h;
      });

      const arrowId = createMilaboardId();
      setItems(prev => [...prev, {
        id: arrowId, type: 'arrow', x: 0, y: 0,
        data: {
          startId: activeDrag.startItemId,
          endId: targetItem ? targetItem.id : null,
          endPoint: targetItem ? null : { x: worldX, y: worldY },
          cpOffset: { x: 0, y: 0 }
        }
      }]);
      setSelectedItemIds([arrowId]);
      if (liveLinkRef.current) liveLinkRef.current.setAttribute('d', '');
      try {
        if (boardRef.current?.hasPointerCapture(activeDrag.pointerId)) {
          boardRef.current.releasePointerCapture(activeDrag.pointerId);
        }
      } catch {
        // Ignore stale pointer ids after the browser has already released capture.
      }
    }

    if (activeDrag?.type === 'anchor_arrow') {
      const rect = boardRef.current.getBoundingClientRect();
      const worldX = (e.clientX - rect.left - transform.x) / transform.scale;
      const worldY = (e.clientY - rect.top - transform.y) / transform.scale;

      const targetItem = items.slice().reverse().find(i => {
        if (i.type === 'arrow') return false;
        const w = i.data.width || gridSize * 5;
        const h = i.data.height || gridSize * 5;
        return worldX >= i.x && worldX <= i.x + w && worldY >= i.y && worldY <= i.y + h;
      });

      if (targetItem) {
        setItems(prev => prev.map(item => {
          if (item.id !== activeDrag.itemId) return item;
          return {
            ...item,
            data: activeDrag.anchor === 'start'
              ? { ...item.data, startId: targetItem.id, startPoint: null }
              : { ...item.data, endId: targetItem.id, endPoint: null }
          };
        }));
      }

      try {
        if (boardRef.current?.hasPointerCapture(activeDrag.pointerId)) {
          boardRef.current.releasePointerCapture(activeDrag.pointerId);
        }
      } catch {
        // Ignore stale pointer ids after the browser has already released capture.
      }
    }

    if (activeDrag?.type === 'move_arrow') {
      try {
        if (boardRef.current?.hasPointerCapture(activeDrag.pointerId)) {
          boardRef.current.releasePointerCapture(activeDrag.pointerId);
        }
      } catch {
        // Ignore stale pointer ids after the browser has already released capture.
      }
    }

    if (activeDrag?.type === 'drawing') {
      const finalPoints = [...livePointsRef.current];
      if (finalPoints.length > 0) {
        setDrawingMode(prev => ({
          ...prev,
          strokes: [...prev.strokes, {
            id: createMilaboardId(), points: finalPoints, color: brushSettings.color, size: brushSettings.size
          }]
        }));
      }
      livePointsRef.current = [];
      if (liveStrokeRef.current) liveStrokeRef.current.setAttribute('points', '');
    }

    dragState.current = null;
    bumpDragRender();
    setSelectionBox(null);
    setCursorMode('auto');
    setIsDraggingOverTrash(false);
    setDropTargetColumnId(null);
  };

  useEffect(() => {
    const handleWindowPointerMove = (e) => {
      if (dragState.current?.type === 'linking' || dragState.current?.type === 'anchor_arrow' || dragState.current?.type === 'move_arrow') handlePointerMove(e);
    };
    const handleWindowPointerUp = (e) => {
      if (dragState.current?.type === 'linking' || dragState.current?.type === 'anchor_arrow' || dragState.current?.type === 'move_arrow') handlePointerUp(e);
    };

    window.addEventListener('pointermove', handleWindowPointerMove);
    window.addEventListener('pointerup', handleWindowPointerUp);
    window.addEventListener('pointercancel', handleWindowPointerUp);

    return () => {
      window.removeEventListener('pointermove', handleWindowPointerMove);
      window.removeEventListener('pointerup', handleWindowPointerUp);
      window.removeEventListener('pointercancel', handleWindowPointerUp);
    };
  });

  // --- DRAG & DROP FROM SIDEBAR ---
  const handleDragStart = (e, type) => {
    e.dataTransfer.setData('application/board-item', type);
    e.dataTransfer.effectAllowed = 'copy';
    const spec = resolveDropSpec(type);
    const ghost = document.getElementById(`ghost-${type}`) || document.getElementById(`ghost-${spec.type}`);
    if (ghost && toolRegistry[spec.type]) {
      const toolData = toolRegistry[spec.type].getInitialData();
      const w = toolData.width || gridSize * 5;
      const h = toolData.height || gridSize * 5;
      e.dataTransfer.setDragImage(ghost, w / 2, h / 2);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDropTargetColumnId(null);
    const dragType = e.dataTransfer.getData('application/board-item');
    if (!dragType) return;
    const dropSpec = resolveDropSpec(dragType);
    const type = dropSpec.type;
    if (!toolRegistry[type]) return;

    const rect = boardRef.current.getBoundingClientRect();
    const tool = toolRegistry[type];
    const initialData = { ...tool.getInitialData(), ...dropSpec.dataOverrides };

    const itemWidth = initialData.width || gridSize * 5;
    const itemHeight = initialData.height || gridSize * 5;

    const worldX = (e.clientX - rect.left - transform.x) / transform.scale;
    const worldY = (e.clientY - rect.top - transform.y) / transform.scale;

    if (type === 'arrow') {
      const halfLength = gridSize * 2.5;
      const arrowId = createMilaboardId();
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
      const targetColumn = items.slice().reverse().find(i => {
        if (i.type !== 'column') return false;
        const w = i.data.width || gridSize * 5;
        const h = i.data.height || gridSize * 5;
        return worldX >= i.x && worldX <= i.x + w && worldY >= i.y && worldY <= i.y + h;
      });
      if (targetColumn) {
        const newCard = { id: createMilaboardId(), type, data: initialData };
        setItems(prev => prev.map(i => i.id === targetColumn.id ? { ...i, data: { ...i.data, cards: [...(i.data.cards || []), newCard] } } : i));
        setSelectedItemIds([targetColumn.id]);
        return;
      }
    }

    let rawX = snapToGrid(worldX - itemWidth / 2);
    let rawY = snapToGrid(worldY - itemHeight / 2);

    setItems(prev => {
      const newItem = { id: createMilaboardId(), type: type, x: rawX, y: rawY, data: initialData };
      setSelectedItemIds([newItem.id]);
      return [...prev, newItem];
    });
  };

  const handleDoubleClick = (e) => {
    if (drawingMode) return;
    if (e.button !== 0) return;

    const rect = boardRef.current.getBoundingClientRect();
    const worldX = (e.clientX - rect.left - transform.x) / transform.scale;
    const worldY = (e.clientY - rect.top - transform.y) / transform.scale;

    const noteTool = toolRegistry['note'];
    if (!noteTool) return;
    const initialData = noteTool.getInitialData();
    const itemWidth = initialData.width || 288;
    const itemHeight = initialData.height || 96;

    const targetX = snapToGrid(worldX - itemWidth / 2);
    const targetY = snapToGrid(worldY - itemHeight / 2);

    const newNoteId = createMilaboardId();
    const newNote = {
      id: newNoteId,
      type: 'note',
      x: targetX,
      y: targetY,
      data: initialData
    };

    setItems(prev => [...prev, newNote]);
    setSelectedItemIds([newNoteId]);
    setEditingItemId(newNoteId);
  };

  // --- CONTEXT MENU ACTIONS ---
  const getContextMenuWorldPoint = () => {
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };

    return {
      x: (contextMenu.x - rect.left - transform.x) / transform.scale,
      y: (contextMenu.y - rect.top - transform.y) / transform.scale
    };
  };

  const createItemFromContextMenu = (rawType, dataOverrides = {}) => {
    const spec = resolveDropSpec(rawType);
    const tool = toolRegistry[spec.type];
    if (!tool) return;

    const point = getContextMenuWorldPoint();
    const initialData = { ...tool.getInitialData(), ...spec.dataOverrides, ...dataOverrides };
    const itemWidth = initialData.width || gridSize * 5;
    const itemHeight = initialData.height || gridSize * 4;
    const newItemId = createMilaboardId();
    const newItem = {
      id: newItemId,
      type: spec.type,
      x: snapToGrid(point.x - itemWidth / 2),
      y: snapToGrid(point.y - itemHeight / 2),
      data: initialData
    };

    setItems(prev => [...prev, newItem]);
    setSelectedItemIds([newItemId]);
    setEditingItemId(spec.type === 'note' || spec.type === 'column' ? newItemId : null);
    closeContextMenu();
  };

  const createLineFromContextMenu = () => {
    const point = getContextMenuWorldPoint();
    const startPoint = { x: snapToGrid(point.x - gridSize * 2), y: snapToGrid(point.y) };
    const endPoint = { x: snapToGrid(point.x + gridSize * 2), y: snapToGrid(point.y) };
    const newItemId = createMilaboardId();

    setItems(prev => [...prev, {
      id: newItemId,
      type: 'arrow',
      x: Math.min(startPoint.x, endPoint.x),
      y: Math.min(startPoint.y, endPoint.y),
      data: { ...toolRegistry.arrow.getInitialData(), startPoint, endPoint }
    }]);
    setSelectedItemIds([newItemId]);
    setEditingItemId(null);
    closeContextMenu();
  };

  const selectAllItemsFromContextMenu = () => {
    setSelectedItemIds(items.map(item => item.id));
    closeContextMenu();
  };

  const sendSelectionToFront = () => {
    setItems(prev => {
      const selectedSet = new Set(selectedItemIds);
      return [...prev.filter(i => !selectedSet.has(i.id)), ...prev.filter(i => selectedSet.has(i.id))];
    });
    closeContextMenu();
  };

  const sendSelectionToBack = () => {
    setItems(prev => {
      const selectedSet = new Set(selectedItemIds);
      return [...prev.filter(i => selectedSet.has(i.id)), ...prev.filter(i => !selectedSet.has(i.id))];
    });
    closeContextMenu();
  };

  const duplicateSelection = () => {
    setItems(prev => {
      let newItems = [...prev];
      let newIds = [];
      const itemsToDuplicate = prev.filter(i => selectedItemIds.includes(i.id));
      itemsToDuplicate.forEach(item => {
        const duplicatedItem = { ...item, id: createMilaboardId() };
        duplicatedItem.x = item.x + gridSize;
        duplicatedItem.y = item.y + gridSize;
        newItems.push(duplicatedItem);
        newIds.push(duplicatedItem.id);
      });
      setSelectedItemIds(newIds);
      return newItems;
    });
    closeContextMenu();
  };

  const deleteSelection = () => {
    setItems(prev => keepRenderableArrows(prev.filter(i => !selectedItemIds.includes(i.id))));
    setSelectedItemIds([]);
    closeContextMenu();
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

  const updateItemData = (id, newData) => setItems(prev => prev.map(item => item.id === id ? { ...item, data: newData } : item));
  const contextItem = contextMenu.itemId ? items.find(item => item.id === contextMenu.itemId) : null;

  // ── Auth gates ─────────────────────────────────────────────────────────
  if (authState === null) {
    // Still checking session — show a minimal centered spinner
    return (
      <div className="flex items-center justify-center min-h-screen w-full bg-zinc-950">
        <Loader2 size={28} className="text-violet-400 animate-spin" />
      </div>
    );
  }

  if (authState === false) {
    return <LoginPage onLogin={(user) => setAuthState(user)} />;
  }

  return (
    // Key on username: if the logged-in user ever changes, React fully re-mounts
    // this tree, clearing all stale board state from the previous account.
    <div key={authState.username} className="flex flex-col h-screen w-full overflow-hidden font-sans relative selection:bg-blue-500/30" style={{ backgroundColor: 'var(--mila-page-bg)', color: 'var(--mila-text-primary)' }}>

      {drawingMode && (
        <DrawingToolbar
          drawingMode={drawingMode}
          setDrawingMode={setDrawingMode}
          brushSettings={brushSettings}
          setBrushSettings={setBrushSettings}
          getAdaptiveColor={getAdaptiveColor}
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
        boardIconOptions={boardIconOptions}
        onOpenBoard={openBoard}
        isAccountMenuOpen={isAccountMenuOpen}
        onToggleAccountMenu={() => setIsAccountMenuOpen(prev => !prev)}
      />

      {isAccountMenuOpen && (
        <AccountMenu
          userSettings={userSettings}
          username={authState?.username}
          onOpenSettings={openSettings}
          onLogout={logout}
          onClose={() => setIsAccountMenuOpen(false)}
        />
      )}

      {/* MAIN CONTAINER */}
      <div className="flex-1 min-h-0 flex flex-row overflow-hidden relative" style={{ backgroundColor: boardBackgroundColor }}>
        {isMoreToolbarOpen && (
          <div className="fixed inset-0 z-[19]" onPointerDown={() => setIsMoreToolbarOpen(false)} />
        )}

        <Sidebar
          onToolDragStart={handleDragStart}
          onStartDrawing={startDrawing}
          isMoreToolbarOpen={isMoreToolbarOpen}
          onToggleMoreToolbar={() => setIsMoreToolbarOpen(prev => !prev)}
          onCloseMoreToolbar={() => setIsMoreToolbarOpen(false)}
          selectedCount={selectedItemIds.length}
          isDraggingOverTrash={isDraggingOverTrash}
          onTrashClick={() => {
            if (selectedItemIds.length > 0) {
              setItems(prev => keepRenderableArrows(prev.filter(i => !selectedItemIds.includes(i.id))));
              setSelectedItemIds([]);
            }
          }}
          onPointerDown={() => { if (contextMenu.visible) closeContextMenu(); }}
        />

        {/* BOARD CANVAS */}
        <div
          ref={boardRef}
          className="flex-1 relative overflow-hidden"
          style={{ cursor: drawingMode ? 'crosshair' : cursorMode, backgroundColor: boardBackgroundColor }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
          onDragOver={(e) => {
            e.preventDefault();
            // Highlight the column under a sidebar-tool drag too
            const rect = boardRef.current.getBoundingClientRect();
            const worldX = (e.clientX - rect.left - transform.x) / transform.scale;
            const worldY = (e.clientY - rect.top - transform.y) / transform.scale;
            const hoverColumn = items.slice().reverse().find(i => {
              if (i.type !== 'column') return false;
              const w = i.data.width || gridSize * 5;
              const h = i.data.height || gridSize * 5;
              return worldX >= i.x && worldX <= i.x + w && worldY >= i.y && worldY <= i.y + h;
            });
            setDropTargetColumnId(hoverColumn ? hoverColumn.id : null);
          }}
          onDragLeave={() => setDropTargetColumnId(null)}
          onDrop={handleDrop}
          onDoubleClick={handleDoubleClick}
          onContextMenu={(e) => { e.preventDefault(); !drawingMode && setContextMenu({ visible: true, x: e.clientX, y: e.clientY, itemId: null }); }}
        >
          {/* Infinite Grid Background */}
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              backgroundImage: gridBackgroundImage,
              backgroundSize: `${backgroundSize}px ${backgroundSize}px`,
              backgroundPosition: `${bgOffsetX}px ${bgOffsetY}px`,
            }}
          />
          <div className="absolute right-4 top-4 rounded-[3px] px-3 py-1.5 text-[12px] font-semibold shadow-sm pointer-events-none" style={{ backgroundColor: 'var(--mila-board-unsorted-bg)', borderColor: 'var(--mila-board-unsorted-border)', color: 'var(--mila-board-unsorted-text)', borderWidth: 1, borderStyle: 'solid' }}>
            0 Unsorted
          </div>

          {/* Transform Container - Base Board Items Layer */}
          <div
            className="absolute top-0 left-0 transform-origin-top-left"
            style={{ transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.scale})` }}
          >
            {items.map(item => {
              const tool = toolRegistry[item.type];
              if (!tool) return null;

              const isSelected = selectedItemIds.includes(item.id);
              const isEditing = editingItemId === item.id;
              // Anything being click-dragged floats above column cards so the drop target stays visible
              const isBeingDragged = dragState.current?.type === 'drag' && dragState.current.items?.some(d => d.id === item.id);

              return (
                <div
                  key={item.id}
                  className={`absolute group ${drawingMode || item.type === 'draw' || item.type === 'arrow' ? 'pointer-events-none' : ''}`}
                  style={{ transform: `translate(${item.x}px, ${item.y}px)`, zIndex: isBeingDragged ? 30 : undefined }}
                  onPointerDown={(e) => handleItemPointerDown(e, item)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    tool.onDoubleClick(item, { isSelected, isEditing, setEditing: (state) => setEditingItemId(state ? item.id : null), setDrawingMode, updateItemData, openBoard });
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault(); e.stopPropagation();
                    if (!selectedItemIds.includes(item.id)) setSelectedItemIds([item.id]);
                    setContextMenu({ visible: true, x: e.clientX, y: e.clientY, itemId: item.id });
                  }}
                >
                  {tool.render(item, {
                    isSelected,
                    isEditing,
                    isDropTarget: dropTargetColumnId === item.id,
                    drawingMode,
                    theme,
                    allItems: items,
                    childCount: childCounts[item.id] || 0,
                    childCounts,
                    setEditing: (state) => setEditingItemId(state ? item.id : null),
                    openBoard,
                    updateItemData,
                    onResizeStart: handleResizePointerDown,
                    onLinkStart: handleLinkPointerDown,
                    onCardDragStart: handleCardPointerDown,
                    onArrowCurveStart: handleArrowCurvePointerDown,
                    onArrowAnchorStart: handleArrowAnchorPointerDown,
                    onArrowMoveStart: handleArrowMovePointerDown
                  })}
                </div>
              );
            })}
          </div>

          {/* Focus Mode Washout Overlay - Sits directly over the board items */}
          {drawingMode && (
            <div className="absolute inset-0 bg-gray-400/20 pointer-events-none z-[45] backdrop-blur-[1.5px] transition-all duration-300" />
          )}

          {/* Transform Container - UI Elements & Active Drawing Strokes Layer */}
          <div
            className="absolute top-0 left-0 transform-origin-top-left pointer-events-none z-50"
            style={{ transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.scale})` }}
          >
            {/* Marquee Selection Box */}
            {selectionBox && (
              <div
                className="absolute border border-blue-500 bg-blue-500/10 pointer-events-none z-50"
                style={{
                  left: Math.min(selectionBox.startX, selectionBox.endX),
                  top: Math.min(selectionBox.startY, selectionBox.endY),
                  width: Math.abs(selectionBox.endX - selectionBox.startX),
                  height: Math.abs(selectionBox.endY - selectionBox.startY),
                }}
              />
            )}

            {/* Live Hover Link Line */}
            <svg className="absolute top-0 left-0 overflow-visible pointer-events-none z-50">
              <defs>
                <marker id="live-link-arrowhead" markerWidth="10" markerHeight="7" refX="9" refY="3.5" orient="auto">
                  <polygon points="0 0, 10 3.5, 0 7" fill="#a8a8a8" />
                </marker>
              </defs>
              <path
                ref={liveLinkRef}
                d=""
                fill="none"
                stroke="#a8a8a8"
                strokeWidth="2"
                markerEnd="url(#live-link-arrowhead)"
                className="pointer-events-none"
              />
            </svg>

            {/* Drawing Mode Stroke Renderer */}
            {drawingMode && (
              <svg className="absolute top-0 left-0 overflow-visible pointer-events-none z-50">
                {drawingMode.strokes.map(s => (
                  <polyline
                    key={s.id}
                    points={s.points.map(p => `${p.x},${p.y}`).join(' ')}
                    fill="none"
                    stroke={getAdaptiveColor(s.color || '#334155')}
                    strokeWidth={s.size || 4}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                ))}
                <polyline
                  ref={liveStrokeRef}
                  fill="none"
                  stroke={getAdaptiveColor(brushSettings.color)}
                  strokeWidth={brushSettings.size}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            )}
          </div>

        </div>
      </div>

      {contextMenu.visible && (
        <BoardContextMenu
          contextMenu={contextMenu}
          contextItem={contextItem}
          boardIconOptions={boardIconOptions}
          boardColorOptions={boardColorOptions}
          boardBackgroundColor={boardBackgroundColor}
          gridStyle={canvasSettings.gridStyle}
          onClose={closeContextMenu}
          onUpdateItemData={updateItemData}
          onSendToFront={sendSelectionToFront}
          onSendToBack={sendSelectionToBack}
          onDuplicate={duplicateSelection}
          onDelete={deleteSelection}
          onSelectAll={selectAllItemsFromContextMenu}
          onCreateItem={createItemFromContextMenu}
          onCreateLine={createLineFromContextMenu}
          onSetBoardBackground={setBoardBackgroundColor}
          onToggleDotGrid={toggleDotGrid}
        />
      )}

      {/* Settings Modal Overlay */}
      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={closeSettings}
        activeTab={settingsTab}
        onChangeActiveTab={changeSettingsTab}
        userSettings={userSettings}
        onSaveUserSettings={saveUserSettings}
        canvasSettings={canvasSettings}
        onSaveCanvasSettings={saveCanvasSettings}
        items={items}
        setItems={setItems}
        boardTitle={breadcrumbs[breadcrumbs.length - 1]?.title}
        themeMode={themeMode}
        onChangeThemeMode={setThemeMode}
      />

    </div>
  );
}
