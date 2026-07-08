import React, { useState, useRef, useEffect, useCallback, useReducer } from 'react';
import { 
  Pen, Eraser,
  Trash2, Copy, BringToFront, SendToBack, ChevronRight, Layers,
  Home, Palette, Folder, Gamepad2, LayoutTemplate, PenSquare,
  Sun, Moon, Settings, LogOut, Loader2
} from 'lucide-react';
import SettingsModal from './components/SettingsModal.jsx';
import LoginPage from './components/LoginPage.jsx';
import { dist2, distToSegmentSquared } from './lib/geometry.js';
import { tools, toolRegistry } from './tools/registry.jsx';

export default function App() {
  const getBoardIdFromPath = () => {
    const match = window.location.pathname.match(/^\/boards\/([^/]+)/);
    return match ? decodeURIComponent(match[1]) : 'home';
  };

  // authState: null = checking, false = not logged in, { username } = logged in
  const [authState, setAuthState] = useState(null);

  useEffect(() => {
    fetch('/api/auth/me', { credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => setAuthState(data ? { username: data.username } : false))
      .catch(() => setAuthState(false));
  }, []);

  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    // Full page reload clears all React state, preventing stale board data
    // from one account bleeding into the next session.
    window.location.href = '/';
  };

  const [themeMode, setThemeMode] = useState(() => {
    const saved = localStorage.getItem('theme_mode');
    return saved || 'system';
  });

  const [theme, setTheme] = useState(() => {
    if (themeMode === 'system') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    return themeMode;
  });

  useEffect(() => {
    if (themeMode === 'system') {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      setTheme(mq.matches ? 'dark' : 'light');
      const handler = (e) => setTheme(e.matches ? 'dark' : 'light');
      mq.addEventListener('change', handler);
      return () => mq.removeEventListener('change', handler);
    } else {
      setTheme(themeMode);
    }
  }, [themeMode]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('theme-transition');
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem('theme_mode', themeMode);
  }, [theme, themeMode]);

  const getAdaptiveColor = (c) => {
    if (c === '#334155' || !c) return theme === 'dark' ? '#d4d4d8' : '#334155';
    return c;
  };

  const [transform, setTransform] = useState({ x: 0, y: 0, scale: 1 });
  const [isDraggingOverTrash, setIsDraggingOverTrash] = useState(false);
  const [dropTargetColumnId, setDropTargetColumnId] = useState(null);
  // dragState is a ref, so renders that read it (isBeingDragged) need a kick when a drag ends
  const [, bumpDragRender] = useReducer(c => c + 1, 0);
  
  const [currentBoardId, setCurrentBoardId] = useState(getBoardIdFromPath);
  const [breadcrumbs, setBreadcrumbs] = useState([{ id: 'home', title: 'Home', color: null, icon: 'home' }]);
  const [childCounts, setChildCounts] = useState({});
  const [items, setItems] = useState([]);
  
  // Selection & Interaction States
  const [selectedItemIds, setSelectedItemIds] = useState([]);
  const [selectionBox, setSelectionBox] = useState(null); // Marquee Box
  const [editingItemId, setEditingItemId] = useState(null);
  
  // Drawing Tool State
  const [drawingMode, setDrawingMode] = useState(null); // null OR { tool: 'pen'|'eraser', itemId, strokes }
  const [brushSettings, setBrushSettings] = useState({ color: '#334155', size: 4 });
  
  const [cursorMode, setCursorMode] = useState('auto'); // auto, grabbing, nwse-resize, crosshair
  const [contextMenu, setContextMenu] = useState({ visible: false, x: 0, y: 0, itemId: null });
  
  // Settings States
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [userSettings, setUserSettings] = useState(() => {
    const saved = localStorage.getItem('user_settings');
    return saved ? JSON.parse(saved) : {
      name: 'Milaboard User',
      email: 'user@milaboard.com',
      avatarEmoji: '✨',
      avatarColor: 'linear-gradient(135deg, #6366f1 0%, #a855f7 100%)',
      initials: 'MU'
    };
  });

  const [canvasSettings, setCanvasSettings] = useState(() => {
    const saved = localStorage.getItem('canvas_settings');
    return saved ? JSON.parse(saved) : {
      snapToGrid: true,
      gridSize: 24,
      gridStyle: 'dots'
    };
  });

  const saveUserSettings = (updated) => {
    setUserSettings(updated);
    localStorage.setItem('user_settings', JSON.stringify(updated));
  };

  const saveCanvasSettings = (updated) => {
    setCanvasSettings(updated);
    localStorage.setItem('canvas_settings', JSON.stringify(updated));
  };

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
  const hasLoadedBoardRef = useRef(false);
  const saveTimerRef = useRef(null);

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
          const remainingIds = new Set(remaining.map(i => i.id));
          // Clean up orphaned arrows automatically
          return remaining.filter(i => i.type !== 'arrow' || (remainingIds.has(i.data.startId) && remainingIds.has(i.data.endId)));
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
              const newItem = { ...itemToPaste, id: crypto.randomUUID() };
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

  const loadBoard = useCallback(async (boardId) => {
    hasLoadedBoardRef.current = false;
    setSelectedItemIds([]);
    setEditingItemId(null);
    setContextMenu({ visible: false, x: 0, y: 0, itemId: null });
    setTransform({ x: 0, y: 0, scale: 1 });

    const response = await fetch(`/api/boards/${encodeURIComponent(boardId)}`, { credentials: 'same-origin' });
    if (response.status === 401) { setAuthState(false); return; }
    if (!response.ok) throw new Error(`Failed to load board ${boardId}`);
    const payload = await response.json();
    setItems(payload.items || []);
    setBreadcrumbs(payload.breadcrumbs || [{ id: 'home', title: 'Home', color: null, icon: 'home' }]);
    setChildCounts(payload.childCounts || {});
    window.requestAnimationFrame(() => {
      hasLoadedBoardRef.current = true;
    });
  }, []);

  useEffect(() => {
    if (!authState) return; // don't fetch before session is confirmed
    loadBoard(currentBoardId).catch((error) => console.error(error));
  }, [currentBoardId, loadBoard, authState]);

  useEffect(() => {
    const handlePopState = () => setCurrentBoardId(getBoardIdFromPath());
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    if (!hasLoadedBoardRef.current) return;
    window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/boards/${encodeURIComponent(currentBoardId)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items }),
          credentials: 'same-origin'
        });
        if (response.status === 401) { setAuthState(false); return; }
        if (response.ok) {
          const payload = await response.json();
          setBreadcrumbs(payload.breadcrumbs || breadcrumbs);
          setChildCounts(payload.childCounts || {});
        }
      } catch (error) {
        console.error(error);
      }
    }, 350);

    return () => window.clearTimeout(saveTimerRef.current);
  }, [items, currentBoardId]);

  const openBoard = useCallback((boardId) => {
    const nextPath = boardId === 'home' ? '/' : `/boards/${encodeURIComponent(boardId)}`;
    window.history.pushState({}, '', nextPath);
    setCurrentBoardId(boardId);
  }, []);


  // --- BACKGROUND GRID RENDER LOGIC ---
  const backgroundSize = gridSize * transform.scale;
  const dotOpacity = Math.max(0.08, Math.min(0.3, transform.scale * 0.3));
  const dotSize = Math.max(1, 1.5 * transform.scale);
  const bgOffsetX = transform.x - backgroundSize / 2;
  const bgOffsetY = transform.y - backgroundSize / 2;

  // Adaptive grid dot color
  const gridDotColor = theme === 'dark' 
    ? `rgba(226, 232, 240, ${dotOpacity})` 
    : `rgba(148, 163, 184, ${dotOpacity})`;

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
          id: crypto.randomUUID(), type: 'draw', x: minX, y: minY,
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
    dragState.current = { type: 'linking', startItemId: item.id };
    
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
          return { ...item, data: { ...item.data, cpOffset: { x: item.data.cpOffset.x + dxWorld, y: item.data.cpOffset.y + dyWorld } } };
        }
        return item;
      }));
      dragState.current.startX = e.clientX;
      dragState.current.startY = e.clientY;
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
             const duplicateId = crypto.randomUUID();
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
        const remainingIds = new Set(remaining.map(i => i.id));
        return remaining.filter(i => i.type !== 'arrow' || (remainingIds.has(i.data.startId) && remainingIds.has(i.data.endId)));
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
          const remainingIds = new Set(remaining.map(i => i.id));
          return remaining.filter(i => i.type !== 'arrow' || (remainingIds.has(i.data.startId) && remainingIds.has(i.data.endId)));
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

      if (targetItem) {
        setItems(prev => [...prev, {
          id: crypto.randomUUID(), type: 'arrow', x: 0, y: 0, 
          data: { startId: activeDrag.startItemId, endId: targetItem.id, cpOffset: {x: 0, y: 0} }
        }]);
      }
      if (liveLinkRef.current) liveLinkRef.current.setAttribute('d', '');
    }

    if (activeDrag?.type === 'drawing') {
      const finalPoints = [...livePointsRef.current];
      if (finalPoints.length > 0) {
        setDrawingMode(prev => ({ 
          ...prev, 
          strokes: [...prev.strokes, { 
            id: crypto.randomUUID(), points: finalPoints, color: brushSettings.color, size: brushSettings.size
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

  // --- DRAG & DROP FROM SIDEBAR ---
  const handleDragStart = (e, type) => {
    e.dataTransfer.setData('application/board-item', type);
    e.dataTransfer.effectAllowed = 'copy';
    const ghost = document.getElementById(`ghost-${type}`);
    if (ghost) {
      const toolData = toolRegistry[type].getInitialData();
      const w = toolData.width || gridSize * 5;
      const h = toolData.height || gridSize * 5;
      e.dataTransfer.setDragImage(ghost, w / 2, h / 2);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDropTargetColumnId(null);
    const type = e.dataTransfer.getData('application/board-item');
    if (!type || !toolRegistry[type]) return;

    const rect = boardRef.current.getBoundingClientRect();
    const tool = toolRegistry[type];
    const initialData = tool.getInitialData();
    
    const itemWidth = initialData.width || gridSize * 5;
    const itemHeight = initialData.height || gridSize * 5;

    const worldX = (e.clientX - rect.left - transform.x) / transform.scale;
    const worldY = (e.clientY - rect.top - transform.y) / transform.scale;

    // Dropping a sidebar tool onto a column adds it as a card instead
    if (type !== 'column') {
      const targetColumn = items.slice().reverse().find(i => {
        if (i.type !== 'column') return false;
        const w = i.data.width || gridSize * 5;
        const h = i.data.height || gridSize * 5;
        return worldX >= i.x && worldX <= i.x + w && worldY >= i.y && worldY <= i.y + h;
      });
      if (targetColumn) {
        const newCard = { id: crypto.randomUUID(), type, data: initialData };
        setItems(prev => prev.map(i => i.id === targetColumn.id ? { ...i, data: { ...i.data, cards: [...(i.data.cards || []), newCard] } } : i));
        setSelectedItemIds([targetColumn.id]);
        return;
      }
    }

    let rawX = snapToGrid(worldX - itemWidth / 2);
    let rawY = snapToGrid(worldY - itemHeight / 2);

    setItems(prev => {
      const newItem = { id: crypto.randomUUID(), type: type, x: rawX, y: rawY, data: initialData };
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

    const newNoteId = crypto.randomUUID();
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

  const updateItemData = (id, newData) => setItems(prev => prev.map(item => item.id === id ? { ...item, data: newData } : item));
  const contextItem = contextMenu.itemId ? items.find(item => item.id === contextMenu.itemId) : null;
  const boardIconOptions = [
    { value: 'pen', label: 'Sketch', icon: PenSquare },
    { value: 'folder', label: 'Folder', icon: Folder },
    { value: 'layout', label: 'Board', icon: LayoutTemplate },
    { value: 'gamepad', label: 'Game', icon: Gamepad2 }
  ];
  const boardColorOptions = ['#dc9393', '#d15ce7', '#91bfd9', '#f0a08e', '#f59e0b', '#22c55e', '#3b82f6', '#64748b'];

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
    <div key={authState.username} className="flex flex-col h-screen w-full bg-gray-50 dark:bg-zinc-950 overflow-hidden font-sans text-gray-800 dark:text-zinc-100 relative selection:bg-blue-200 dark:selection:bg-blue-900/40">
      
      {/* DRAWING OVERLAY TOOLBAR */}
      {drawingMode && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 bg-white dark:bg-zinc-900 rounded-lg shadow-xl border border-gray-200 dark:border-zinc-800 p-2 flex items-center space-x-2 z-50 pointer-events-auto select-none">
          <button 
            className={`p-2 rounded transition-colors ${drawingMode.tool === 'pen' ? 'bg-orange-100 text-orange-600 dark:bg-orange-950/40 dark:text-orange-400' : 'hover:bg-gray-100 dark:hover:bg-zinc-800 text-gray-600 dark:text-zinc-300'}`}
            onClick={() => setDrawingMode({ ...drawingMode, tool: 'pen' })}
          >
            <Pen size={20} />
          </button>

          <div className={`relative group flex items-center justify-center p-2 rounded hover:bg-gray-100 dark:hover:bg-zinc-800 cursor-pointer ${drawingMode.tool !== 'pen' ? 'opacity-50 pointer-events-none' : ''}`}>
            <div className="w-5 h-5 rounded-full border border-gray-300 dark:border-zinc-700 shadow-inner" style={{backgroundColor: getAdaptiveColor(brushSettings.color)}} />
            <div className="absolute bottom-full left-0 w-full h-4 bg-transparent" />
            <div className="absolute bottom-[calc(100%+4px)] left-1/2 -translate-x-1/2 hidden group-hover:flex flex-col bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 shadow-xl rounded-lg p-2 space-y-2 mb-1">
              {['#334155', '#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7'].map(c => (
                 <button key={c} onClick={(e) => { e.stopPropagation(); setBrushSettings(s => ({...s, color: c})); }} className={`w-6 h-6 rounded-full border shadow-sm transition-transform hover:scale-110 ${brushSettings.color === c ? 'ring-2 ring-blue-400 ring-offset-1 border-transparent' : 'border-gray-300 dark:border-zinc-700'}`} style={{backgroundColor: getAdaptiveColor(c)}} />
              ))}
            </div>
          </div>

          <div className={`relative group flex items-center justify-center p-2 rounded hover:bg-gray-100 dark:hover:bg-zinc-800 cursor-pointer w-10 ${drawingMode.tool !== 'pen' ? 'opacity-50 pointer-events-none' : ''}`}>
            <div className="rounded-full" style={{width: Math.min(brushSettings.size, 16), height: Math.min(brushSettings.size, 16), backgroundColor: getAdaptiveColor(brushSettings.color)}} />
            <div className="absolute bottom-full left-0 w-full h-4 bg-transparent" />
            <div className="absolute bottom-[calc(100%+4px)] left-1/2 -translate-x-1/2 hidden group-hover:flex flex-col items-center bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 shadow-xl rounded-lg p-3 space-y-3 mb-1">
              {[2, 4, 8, 12, 16].map(s => (
                 <button key={s} onClick={(e) => { e.stopPropagation(); setBrushSettings(prev => ({...prev, size: s})); }} className={`rounded-full shadow-sm hover:scale-110 transition-transform ${brushSettings.size === s ? 'ring-2 ring-blue-400 ring-offset-1' : ''}`} style={{width: s, height: s, backgroundColor: getAdaptiveColor(brushSettings.color)}} />
              ))}
            </div>
          </div>

          <button 
            className={`p-2 rounded transition-colors ${drawingMode.tool === 'eraser' ? 'bg-orange-100 text-orange-600 dark:bg-orange-950/40 dark:text-orange-400' : 'hover:bg-gray-100 dark:hover:bg-zinc-800 text-gray-600 dark:text-zinc-300'}`}
            onClick={() => setDrawingMode({ ...drawingMode, tool: 'eraser' })}
          >
            <Eraser size={20} />
          </button>
          <div className="w-px h-6 bg-gray-200 dark:bg-zinc-800 mx-1" />
          <button className="px-4 py-2 text-sm font-medium hover:bg-gray-100 dark:hover:bg-zinc-800 rounded text-gray-600 dark:text-zinc-300" onClick={discardDrawing}>Discard</button>
          <button className="px-5 py-2 text-sm font-medium bg-[#ec5f32] text-white hover:bg-orange-600 rounded shadow-sm" onClick={saveDrawing}>Save</button>
        </div>
      )}

      {/* OFF-SCREEN GHOST RENDERER FOR DRAG PREVIEWS */}
      <div className="absolute top-[-9999px] left-[-9999px] pointer-events-none">
        {tools.map(tool => {
          const mockItem = { data: tool.getInitialData() };
          return <div id={`ghost-${tool.type}`} key={tool.type} className="opacity-70 scale-100">{tool.render(mockItem, { isSelected: false, isEditing: false })}</div>;
        })}
      </div>

      {/* TOP BAR */}
      <div className="h-11 bg-[#303030] text-white flex items-center justify-between px-4 shadow-sm z-10 select-none w-full">
        {/* Left spacer to visually balance settings gear button */}
        <div className="w-8 h-8 shrink-0" />
        
        <div className="flex items-center justify-center gap-2 min-w-0 max-w-full overflow-hidden">
          {breadcrumbs.map((crumb, index) => {
            const Icon = crumb.id === 'home'
              ? Home
              : (boardIconOptions.find(option => option.value === crumb.icon)?.icon || PenSquare);
            return (
              <React.Fragment key={crumb.id}>
                {index > 0 && <span className="text-white/35 text-sm shrink-0">/</span>}
                <button
                  className="flex items-center gap-2 h-8 px-1.5 rounded hover:bg-white/10 text-sm font-semibold min-w-0"
                  onClick={() => openBoard(crumb.id)}
                  title={crumb.title}
                >
                  <span
                    className={`w-5 h-5 rounded flex items-center justify-center shrink-0 ${crumb.id === 'home' ? 'bg-white text-[#303030]' : 'text-black/70'}`}
                    style={crumb.id === 'home' ? undefined : { backgroundColor: crumb.color || '#dc9393' }}
                  >
                    <Icon size={13} fill="currentColor" />
                  </span>
                  <span className="truncate max-w-[11rem]">{crumb.title}</span>
                </button>
              </React.Fragment>
            );
          })}
        </div>

        {/* Right section: Settings gear + Logout */}
        <div className="flex items-center gap-1.5 shrink-0">
          {authState?.username && (
            <span className="text-xs text-white/40 font-medium select-none hidden sm:block pr-1">
              {authState.username}
            </span>
          )}
          <button
            onClick={() => setIsSettingsOpen(true)}
            className="w-8 h-8 rounded flex items-center justify-center hover:bg-white/10 text-white/80 hover:text-white transition-all duration-200 active:scale-95"
            title="Settings & Profile"
          >
            <Settings size={18} />
          </button>
          <button
            onClick={handleLogout}
            className="w-8 h-8 rounded flex items-center justify-center hover:bg-white/10 text-white/60 hover:text-white transition-all duration-200 active:scale-95"
            title="Log out"
          >
            <LogOut size={16} />
          </button>
        </div>
      </div>

      {/* MAIN CONTAINER */}
      <div className="flex-1 min-h-0 flex flex-row bg-gray-50 dark:bg-zinc-950 overflow-hidden relative">
        {/* SIDEBAR */}
        <div 
          className="bg-[#f5f5f7] dark:bg-zinc-950 shadow-sm z-20 select-none overflow-hidden flex flex-col w-[76px] border-r border-gray-200 dark:border-zinc-900"
          onPointerDown={() => { if (contextMenu.visible) setContextMenu({ ...contextMenu, visible: false }); }}
        >
          <div className="w-[76px] flex flex-col h-full justify-between items-center py-4">
            <div className="flex flex-col items-center space-y-6 w-full">

              
              {/* Tools stack */}
              <div className="flex flex-col items-center space-y-3 w-full">
                {tools.map(tool => {
                  let iconColorClass = "text-gray-500 dark:text-zinc-400";
                  if (tool.type === 'note') iconColorClass = "text-amber-500 dark:text-amber-400";
                  if (tool.type === 'board') iconColorClass = "text-rose-500 dark:text-rose-400";
                  if (tool.type === 'draw') iconColorClass = "text-cyan-500 dark:text-cyan-400";
                  if (tool.type === 'column') iconColorClass = "text-violet-500 dark:text-violet-400";

                  return (
                    <div 
                      key={tool.type}
                      draggable={tool.isDraggable ?? true}
                      onDragStart={(e) => (tool.isDraggable ?? true) && handleDragStart(e, tool.type)}
                      onClick={() => tool.onClick({ setDrawingMode })}
                      className={`group/tool flex flex-col items-center w-full transition-all duration-200 hover:translate-x-[3px] shrink-0 ${(tool.isDraggable ?? true) ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'}`}
                      title={`Drag or click to add a ${tool.name}`}
                    >
                      <div className="w-[46px] h-[46px] flex items-center justify-center rounded-lg bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800/80 shadow-[0_1px_2px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.2)] transition-all duration-200 group-hover/tool:shadow-md group-hover/tool:border-gray-300 dark:group-hover/tool:border-zinc-700">
                        <div className={`transition-transform duration-200 group-hover/tool:scale-110 ${iconColorClass}`}>
                          {tool.icon}
                        </div>
                      </div>
                      <span className="text-[10px] font-semibold tracking-wide uppercase text-gray-400 dark:text-zinc-500 mt-1 select-none">
                        {tool.name}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Bottom section: Trash Bin */}
            <div className="flex flex-col items-center space-y-4 w-full shrink-0">
              <div className="w-8 h-px bg-gray-200 dark:bg-zinc-800" />
              
              <div 
                id="sidebar-trash"
                className="group/tool flex flex-col items-center w-full transition-all duration-200 hover:translate-x-[3px] shrink-0"
                onClick={() => {
                  if (selectedItemIds.length > 0) {
                    setItems(prev => {
                      const remaining = prev.filter(i => !selectedItemIds.includes(i.id));
                      const remainingIds = new Set(remaining.map(i => i.id));
                      return remaining.filter(i => i.type !== 'arrow' || (remainingIds.has(i.data.startId) && remainingIds.has(i.data.endId)));
                    });
                    setSelectedItemIds([]);
                  }
                }}
                title={selectedItemIds.length > 0 ? "Delete selected items" : "Drag items here to delete"}
              >
                <div className={`w-[46px] h-[46px] rounded-lg border flex items-center justify-center transition-all duration-300 ${
                  isDraggingOverTrash 
                    ? 'bg-red-50 dark:bg-red-950/20 border-red-400 dark:border-red-800/80 shadow-md text-red-600 dark:text-red-400 scale-105'
                    : selectedItemIds.length > 0
                      ? 'bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800 group-hover/tool:border-red-300 dark:group-hover/tool:border-red-900/60 text-gray-400 group-hover/tool:text-red-500 dark:text-zinc-500 dark:group-hover/tool:text-red-400 shadow-[0_1px_2px_rgba(0,0,0,0.04)] cursor-pointer'
                      : 'bg-white/50 dark:bg-zinc-900/40 border-gray-100 dark:border-zinc-800/60 text-gray-300 dark:text-zinc-600 cursor-default shadow-inner'
                }`}>
                  <Trash2 
                    size={20} 
                    className={`transition-all duration-300 ${
                      isDraggingOverTrash ? 'animate-bounce text-red-500 dark:text-red-400' : ''
                    }`} 
                  />
                </div>
                <span className={`text-[9px] font-bold tracking-tight mt-1 select-none uppercase ${
                  isDraggingOverTrash 
                    ? 'text-red-500 dark:text-red-400' 
                    : selectedItemIds.length > 0 ? 'text-red-400 dark:text-red-500/80' : 'text-gray-400 dark:text-zinc-500'
                }`}>
                  {isDraggingOverTrash ? 'Delete' : 'Trash'}
                </span>
              </div>

            </div>
          </div>
        </div>

        {/* BOARD CANVAS */}
        <div 
          ref={boardRef}
          className="flex-1 relative overflow-hidden"
          style={{ cursor: drawingMode ? (drawingMode.tool === 'eraser' ? 'crosshair' : 'crosshair') : cursorMode }}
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
                    onArrowCurveStart: handleArrowCurvePointerDown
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
              <path ref={liveLinkRef} d="" fill="none" stroke="#94a3b8" strokeWidth="2" strokeDasharray="4 4" className="pointer-events-none" />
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

      {/* CUSTOM CONTEXT MENU */}
      {contextMenu.visible && (
        <>
          <div className="fixed inset-0 z-40" onPointerDown={() => setContextMenu({ ...contextMenu, visible: false })} onContextMenu={(e) => { e.preventDefault(); setContextMenu({ ...contextMenu, visible: false }); }} />
          <div 
            className="fixed z-50 bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-lg shadow-xl py-1 min-w-[160px] text-sm text-gray-700 dark:text-zinc-200"
            style={{ left: Math.min(contextMenu.x, window.innerWidth - 160), top: Math.min(contextMenu.y, window.innerHeight - 200) }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            {contextMenu.itemId ? (
              <>
                {contextItem?.type === 'board' && (
                  <>
                    <div className="px-3 py-2 space-y-3 min-w-[220px]">
                      <label className="block">
                        <span className="text-xs font-semibold text-gray-400 dark:text-zinc-500 uppercase tracking-wider">Title</span>
                        <input
                          className="mt-1 w-full rounded border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-2 py-1.5 text-sm text-gray-800 dark:text-zinc-100 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/50"
                          value={contextItem.data.label || ''}
                          onChange={(e) => updateItemData(contextItem.id, { ...contextItem.data, label: e.target.value })}
                        />
                      </label>
                      <div>
                        <div className="text-xs font-semibold text-gray-400 dark:text-zinc-500 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                          <Palette size={13} /> Color
                        </div>
                        <div className="grid grid-cols-8 gap-1.5">
                          {boardColorOptions.map(color => (
                            <button
                              key={color}
                              className={`w-6 h-6 rounded-full border shadow-sm hover:scale-110 transition-transform ${contextItem.data.color === color ? 'ring-2 ring-blue-400 ring-offset-1 border-transparent' : 'border-gray-300 dark:border-zinc-700'}`}
                              style={{ backgroundColor: color }}
                              onClick={() => updateItemData(contextItem.id, { ...contextItem.data, color })}
                              title={color}
                            />
                          ))}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs font-semibold text-gray-400 dark:text-zinc-500 uppercase tracking-wider mb-2">Icon</div>
                        <div className="grid grid-cols-4 gap-1.5">
                          {boardIconOptions.map(option => {
                            const Icon = option.icon;
                            return (
                              <button
                                key={option.value}
                                className={`h-8 rounded border flex items-center justify-center hover:bg-gray-50 dark:hover:bg-zinc-800 ${contextItem.data.icon === option.value ? 'border-blue-400 bg-blue-50 text-blue-600 dark:border-blue-500 dark:bg-blue-950/40 dark:text-blue-400' : 'border-gray-200 dark:border-zinc-700 text-gray-500 dark:text-zinc-400'}`}
                                onClick={() => updateItemData(contextItem.id, { ...contextItem.data, icon: option.value })}
                                title={option.label}
                              >
                                <Icon size={16} />
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                    <div className="h-px bg-gray-200 dark:bg-zinc-800 my-1" />
                  </>
                )}
                <div className="relative group">
                  <button className="w-full text-left px-4 py-2 hover:bg-gray-100 dark:hover:bg-zinc-800 flex items-center justify-between">
                    <div className="flex items-center space-x-2"><Layers size={16} className="text-gray-400 dark:text-zinc-500" /> <span className="text-gray-700 dark:text-zinc-300">Send to</span></div>
                    <ChevronRight size={14} className="text-gray-400 dark:text-zinc-500" />
                  </button>
                  <div className="absolute left-full top-0 w-2 h-full bg-transparent" />
                  <div className="absolute left-[calc(100%+4px)] top-0 hidden group-hover:block bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-lg shadow-xl py-1 min-w-[140px]">
                    <button className="w-full text-left px-4 py-2 hover:bg-gray-100 dark:hover:bg-zinc-800 flex items-center space-x-2 text-gray-750 dark:text-zinc-300" onClick={() => { setItems(prev => { const selectedSet = new Set(selectedItemIds); return [...prev.filter(i => !selectedSet.has(i.id)), ...prev.filter(i => selectedSet.has(i.id))]; }); setContextMenu({ ...contextMenu, visible: false }); }}>
                      <BringToFront size={16} className="text-gray-400 dark:text-zinc-500" /> <span>Front</span>
                    </button>
                    <button className="w-full text-left px-4 py-2 hover:bg-gray-100 dark:hover:bg-zinc-800 flex items-center space-x-2 text-gray-750 dark:text-zinc-300" onClick={() => { setItems(prev => { const selectedSet = new Set(selectedItemIds); return [...prev.filter(i => selectedSet.has(i.id)), ...prev.filter(i => !selectedSet.has(i.id))]; }); setContextMenu({ ...contextMenu, visible: false }); }}>
                      <SendToBack size={16} className="text-gray-400 dark:text-zinc-500" /> <span>Back</span>
                    </button>
                  </div>
                </div>
                <div className="h-px bg-gray-200 dark:bg-zinc-800 my-1" />
                <button className="w-full text-left px-4 py-2 hover:bg-gray-100 dark:hover:bg-zinc-800 flex items-center space-x-2 text-gray-750 dark:text-zinc-300" onClick={() => { setItems(prev => { let newItems = [...prev]; let newIds = []; const itemsToDuplicate = prev.filter(i => selectedItemIds.includes(i.id)); itemsToDuplicate.forEach(item => { const duplicatedItem = { ...item, id: crypto.randomUUID() }; duplicatedItem.x = item.x + gridSize; duplicatedItem.y = item.y + gridSize; newItems.push(duplicatedItem); newIds.push(duplicatedItem.id); }); setSelectedItemIds(newIds); return newItems; }); setContextMenu({ ...contextMenu, visible: false }); }}>
                  <Copy size={16} className="text-gray-400 dark:text-zinc-500" /> <span>Duplicate</span>
                </button>
                <div className="h-px bg-gray-200 dark:bg-zinc-800 my-1" />
                <button className="w-full text-left px-4 py-2 hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400 flex items-center space-x-2" onClick={() => { 
                  setItems(prev => {
                    const remaining = prev.filter(i => !selectedItemIds.includes(i.id));
                    const remainingIds = new Set(remaining.map(i => i.id));
                    return remaining.filter(i => i.type !== 'arrow' || (remainingIds.has(i.data.startId) && remainingIds.has(i.data.endId)));
                  }); 
                  setSelectedItemIds([]); 
                  setContextMenu({ ...contextMenu, visible: false }); 
                }}>
                  <Trash2 size={16} /> <span>Delete</span>
                </button>
              </>
            ) : (
              <>
                <div className="px-4 py-2 text-xs font-semibold text-gray-400 dark:text-zinc-500 uppercase tracking-wider border-b border-gray-100 dark:border-zinc-800 mb-1">Board Actions</div>
                <button className="w-full text-left px-4 py-2 hover:bg-gray-100 dark:hover:bg-zinc-800 flex items-center space-x-2 text-gray-750 dark:text-zinc-350" onClick={() => { setTransform({ x: 0, y: 0, scale: 1 }); setContextMenu({ ...contextMenu, visible: false }); }}>
                  <BringToFront size={16} className="text-gray-400 dark:text-zinc-500" /> <span>Reset View</span>
                </button>
              </>
            )}
          </div>
        </>
      )}

      {/* Settings Modal Overlay */}
      <SettingsModal 
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        userSettings={userSettings}
        onSaveUserSettings={saveUserSettings}
        canvasSettings={canvasSettings}
        onSaveCanvasSettings={saveCanvasSettings}
        items={items}
        setItems={setItems}
        boardTitle={breadcrumbs[breadcrumbs.length - 1]?.title}
        theme={theme}
        onChangeTheme={setTheme}
        themeMode={themeMode}
        onChangeThemeMode={setThemeMode}
      />

    </div>
  );
}
