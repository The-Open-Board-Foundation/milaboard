import React, { useState, useRef, useEffect, useCallback } from 'react';
import { 
  Menu, Pen, Eraser,
  Trash2, Copy, BringToFront, SendToBack, ChevronLeft, ChevronRight, Layers
} from 'lucide-react';
import { GRID_SIZE, snapToGrid } from './lib/grid.js';
import { dist2, distToSegmentSquared } from './lib/geometry.js';
import { tools, toolRegistry } from './tools/registry.jsx';

export default function App() {
  const [transform, setTransform] = useState({ x: 0, y: 0, scale: 1 });
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  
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
  
  // Refs
  const boardRef = useRef(null);
  const dragState = useRef(null); 
  const clipboardRef = useRef([]);
  const liveStrokeRef = useRef(null);
  const liveLinkRef = useRef(null);
  const livePointsRef = useRef([]);
  const stateRef = useRef({ items, selectedItemIds, drawingMode });

  // Keep refs updated for global hotkeys
  useEffect(() => { stateRef.current = { items, selectedItemIds, drawingMode }; }, [items, selectedItemIds, drawingMode]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (document.activeElement.tagName === 'TEXTAREA' || document.activeElement.tagName === 'INPUT') return;
      if (stateRef.current.drawingMode) return; 
      
      const { items: currentItems, selectedItemIds: currentSelected } = stateRef.current;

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
          setItems(prev => {
            let newItems = [...prev];
            let newIds = [];
            clipboardRef.current.forEach(itemToPaste => {
              const newItem = { ...itemToPaste, id: crypto.randomUUID() };
              newItem.x = itemToPaste.x + GRID_SIZE;
              newItem.y = itemToPaste.y + GRID_SIZE;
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
    setItems([
      { id: '1', type: 'board', x: 240, y: 168, data: toolRegistry['board'].getInitialData() },
      { id: '2', type: 'note', x: 480, y: 168, data: toolRegistry['note'].getInitialData() }
    ]);
  }, []);


  // --- BACKGROUND GRID RENDER LOGIC ---
  const backgroundSize = GRID_SIZE * transform.scale;
  const dotOpacity = Math.max(0.08, Math.min(0.3, transform.scale * 0.3));
  const dotSize = Math.max(1, 1.5 * transform.scale);
  const bgOffsetX = transform.x - backgroundSize / 2;
  const bgOffsetY = transform.y - backgroundSize / 2;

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
      boardEl.addEventListener('wheel', handleWheel, { passive: false });
      return () => boardEl.removeEventListener('wheel', handleWheel);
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
      const w = Math.max(GRID_SIZE * 2, snapToGrid(maxX - minX));
      const h = Math.max(GRID_SIZE * 2, snapToGrid(maxY - minY));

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
    if (e.button !== 0) return;
    
    const rect = boardRef.current.getBoundingClientRect();
    const worldX = (e.clientX - rect.left - transform.x) / transform.scale;
    const worldY = (e.clientY - rect.top - transform.y) / transform.scale;

    if (drawingMode) {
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

    setSelectedItemIds([]);
    setEditingItemId(null);
    if (contextMenu.visible) setContextMenu({ ...contextMenu, visible: false });

    if (e.shiftKey) {
      setSelectionBox({ startX: worldX, startY: worldY, endX: worldX, endY: worldY });
      dragState.current = { type: 'marquee', startX: worldX, startY: worldY };
      return;
    }

    dragState.current = { type: 'pan', startX: e.clientX, startY: e.clientY };
    setCursorMode('grabbing');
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
      .map(i => ({ id: i.id, startX: i.x, startY: i.y, width: i.data.width || GRID_SIZE * 5, height: i.data.height || GRID_SIZE * 5 }));

    dragState.current = {
      type: 'drag',
      startX: e.clientX,
      startY: e.clientY,
      items: draggedItemsData,
      hasDuplicated: false 
    };
  };

  const handleResizePointerDown = (e, item) => {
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
    e.stopPropagation();
    dragState.current = { type: 'linking', startItemId: item.id };
    
    const cx = item.x + (item.data.width || GRID_SIZE * 5) / 2;
    const cy = item.y + (item.data.height || GRID_SIZE * 5) / 2;
    const rect = boardRef.current.getBoundingClientRect();
    const worldX = (e.clientX - rect.left - transform.x) / transform.scale;
    const worldY = (e.clientY - rect.top - transform.y) / transform.scale;

    if (liveLinkRef.current) liveLinkRef.current.setAttribute('d', `M ${cx},${cy} L ${worldX},${worldY}`);
  };

  const handleArrowCurvePointerDown = (e, item) => {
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

    if (activeDrag.type === 'marquee') {
      setSelectionBox(prev => ({ ...prev, endX: worldX, endY: worldY }));
      const minX = Math.min(activeDrag.startX, worldX);
      const maxX = Math.max(activeDrag.startX, worldX);
      const minY = Math.min(activeDrag.startY, worldY);
      const maxY = Math.max(activeDrag.startY, worldY);

      const newSelectedIds = items.filter(item => {
        const w = item.data.width || GRID_SIZE;
        const h = item.data.height || GRID_SIZE;
        return !(item.x > maxX || item.x + w < minX || item.y > maxY || item.y + h < minY);
      }).map(i => i.id);
      
      setSelectedItemIds(newSelectedIds);
      return;
    }

    if (activeDrag.type === 'linking') {
      if (liveLinkRef.current) {
        const startItem = items.find(i => i.id === activeDrag.startItemId);
        if (startItem) {
          const cx = startItem.x + (startItem.data.width || GRID_SIZE * 5) / 2;
          const cy = startItem.y + (startItem.data.height || GRID_SIZE * 5) / 2;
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
        
        let newWidth = Math.max(GRID_SIZE * 3, snapToGrid(activeDrag.startWidth + dxWorld));
        let newHeight = Math.max(GRID_SIZE * 2, snapToGrid(activeDrag.startHeight + dyWorld));

        if (currentItem.type === 'draw') {
          const ratio = activeDrag.startWidth / activeDrag.startHeight;
          const mouseWidth = activeDrag.startWidth + dxWorld;
          const mouseHeight = activeDrag.startHeight + dyWorld;
          if (mouseWidth / ratio > mouseHeight) {
            newWidth = Math.max(GRID_SIZE * 2, snapToGrid(mouseWidth));
            newHeight = newWidth / ratio;
          } else {
            newHeight = Math.max(GRID_SIZE * 2, snapToGrid(mouseHeight));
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

    if (activeDrag?.type === 'linking') {
      const rect = boardRef.current.getBoundingClientRect();
      const worldX = (e.clientX - rect.left - transform.x) / transform.scale;
      const worldY = (e.clientY - rect.top - transform.y) / transform.scale;

      const targetItem = items.slice().reverse().find(i => {
        if (i.id === activeDrag.startItemId) return false;
        if (i.type === 'arrow') return false; 
        const w = i.data.width || GRID_SIZE * 5;
        const h = i.data.height || GRID_SIZE * 5;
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
    setSelectionBox(null);
    setCursorMode('auto');
  };

  // --- DRAG & DROP FROM SIDEBAR ---
  const handleDragStart = (e, type) => {
    e.dataTransfer.setData('application/board-item', type);
    e.dataTransfer.effectAllowed = 'copy';
    const ghost = document.getElementById(`ghost-${type}`);
    if (ghost) {
      const toolData = toolRegistry[type].getInitialData();
      const w = toolData.width || GRID_SIZE * 5;
      const h = toolData.height || GRID_SIZE * 5;
      e.dataTransfer.setDragImage(ghost, w / 2, h / 2);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    const type = e.dataTransfer.getData('application/board-item');
    if (!type || !toolRegistry[type]) return;

    const rect = boardRef.current.getBoundingClientRect();
    const tool = toolRegistry[type];
    const initialData = tool.getInitialData();
    
    const itemWidth = initialData.width || GRID_SIZE * 5;
    const itemHeight = initialData.height || GRID_SIZE * 5;

    let rawX = snapToGrid((e.clientX - rect.left - transform.x) / transform.scale - itemWidth / 2);
    let rawY = snapToGrid((e.clientY - rect.top - transform.y) / transform.scale - itemHeight / 2);

    setItems(prev => {
      const newItem = { id: crypto.randomUUID(), type: type, x: rawX, y: rawY, data: initialData };
      setSelectedItemIds([newItem.id]);
      return [...prev, newItem];
    });
  };

  const updateItemData = (id, newData) => setItems(prev => prev.map(item => item.id === id ? { ...item, data: newData } : item));

  return (
    <div className="flex h-screen w-full bg-gray-50 overflow-hidden font-sans text-gray-800 relative selection:bg-blue-200">
      
      {/* DRAWING OVERLAY TOOLBAR */}
      {drawingMode && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 bg-white rounded-lg shadow-xl border border-gray-200 p-2 flex items-center space-x-2 z-50 pointer-events-auto select-none">
          <button 
            className={`p-2 rounded transition-colors ${drawingMode.tool === 'pen' ? 'bg-orange-100 text-orange-600' : 'hover:bg-gray-100 text-gray-600'}`}
            onClick={() => setDrawingMode({ ...drawingMode, tool: 'pen' })}
          >
            <Pen size={20} />
          </button>

          <div className={`relative group flex items-center justify-center p-2 rounded hover:bg-gray-100 cursor-pointer ${drawingMode.tool !== 'pen' ? 'opacity-50 pointer-events-none' : ''}`}>
            <div className="w-5 h-5 rounded-full border border-gray-300 shadow-inner" style={{backgroundColor: brushSettings.color}} />
            <div className="absolute bottom-full left-0 w-full h-4 bg-transparent" />
            <div className="absolute bottom-[calc(100%+4px)] left-1/2 -translate-x-1/2 hidden group-hover:flex flex-col bg-white border border-gray-200 shadow-xl rounded-lg p-2 space-y-2 mb-1">
              {['#334155', '#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7'].map(c => (
                 <button key={c} onClick={(e) => { e.stopPropagation(); setBrushSettings(s => ({...s, color: c})); }} className={`w-6 h-6 rounded-full border shadow-sm transition-transform hover:scale-110 ${brushSettings.color === c ? 'ring-2 ring-blue-400 ring-offset-1 border-transparent' : 'border-gray-300'}`} style={{backgroundColor: c}} />
              ))}
            </div>
          </div>

          <div className={`relative group flex items-center justify-center p-2 rounded hover:bg-gray-100 cursor-pointer w-10 ${drawingMode.tool !== 'pen' ? 'opacity-50 pointer-events-none' : ''}`}>
            <div className="rounded-full" style={{width: Math.min(brushSettings.size, 16), height: Math.min(brushSettings.size, 16), backgroundColor: brushSettings.color}} />
            <div className="absolute bottom-full left-0 w-full h-4 bg-transparent" />
            <div className="absolute bottom-[calc(100%+4px)] left-1/2 -translate-x-1/2 hidden group-hover:flex flex-col items-center bg-white border border-gray-200 shadow-xl rounded-lg p-3 space-y-3 mb-1">
              {[2, 4, 8, 12, 16].map(s => (
                 <button key={s} onClick={(e) => { e.stopPropagation(); setBrushSettings(prev => ({...prev, size: s})); }} className={`rounded-full shadow-sm hover:scale-110 transition-transform ${brushSettings.size === s ? 'ring-2 ring-blue-400 ring-offset-1' : ''}`} style={{width: s, height: s, backgroundColor: brushSettings.color}} />
              ))}
            </div>
          </div>

          <button 
            className={`p-2 rounded transition-colors ${drawingMode.tool === 'eraser' ? 'bg-orange-100 text-orange-600' : 'hover:bg-gray-100 text-gray-600'}`}
            onClick={() => setDrawingMode({ ...drawingMode, tool: 'eraser' })}
          >
            <Eraser size={20} />
          </button>
          <div className="w-px h-6 bg-gray-200 mx-1" />
          <button className="px-4 py-2 text-sm font-medium hover:bg-gray-100 rounded text-gray-600" onClick={discardDrawing}>Discard</button>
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

      {/* SIDEBAR */}
      <div 
        className={`bg-white shadow-sm transition-all duration-300 ease-in-out z-20 select-none overflow-hidden flex flex-col ${
          isSidebarOpen ? 'w-64 border-r border-gray-200 translate-x-0' : 'w-0 border-r-0 -translate-x-full'
        }`}
        onPointerDown={() => { if (contextMenu.visible) setContextMenu({ ...contextMenu, visible: false }); }}
      >
        <div className="w-64 flex flex-col h-full">
          <div className="p-4 border-b border-gray-100 flex items-center space-x-2">
            <div className="w-8 h-8 bg-[#dc9393] rounded-lg flex items-center justify-center text-white font-bold">M</div>
            <h1 className="font-semibold text-lg whitespace-nowrap">Milaboard</h1>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-1">
            <div className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3 px-2 mt-2">Additions</div>
            
            {tools.map(tool => (
              <div 
                key={tool.type}
                draggable={tool.isDraggable ?? true}
                onDragStart={(e) => (tool.isDraggable ?? true) && handleDragStart(e, tool.type)}
                onClick={() => tool.onClick({ setDrawingMode })}
                className={`flex items-center space-x-3 p-3 rounded-lg hover:bg-gray-100 text-gray-700 transition-colors ${(tool.isDraggable ?? true) ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'}`}
              >
                <div className="text-gray-500">{tool.icon}</div>
                <span className="text-sm font-medium">{tool.name}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* SIDEBAR TOGGLE */}
      <button 
        onClick={() => setIsSidebarOpen(!isSidebarOpen)}
        className="absolute top-4 z-30 bg-white border border-gray-200 shadow-sm p-1.5 rounded-full hover:bg-gray-50 transition-all text-gray-500"
        style={{ left: isSidebarOpen ? '15rem' : '1rem' }}
      >
        {isSidebarOpen ? <ChevronLeft size={20} /> : <Menu size={20} />}
      </button>

      {/* BOARD CANVAS */}
      <div 
        ref={boardRef}
        className="flex-1 relative overflow-hidden"
        style={{ cursor: drawingMode ? (drawingMode.tool === 'eraser' ? 'crosshair' : 'crosshair') : cursorMode }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
        onDragOver={(e) => e.preventDefault()}
        onDrop={handleDrop}
        onContextMenu={(e) => { e.preventDefault(); !drawingMode && setContextMenu({ visible: true, x: e.clientX, y: e.clientY, itemId: null }); }}
      >
        {/* Infinite Grid Background */}
        <div 
          className="absolute inset-0 pointer-events-none"
          style={{
            backgroundImage: `radial-gradient(circle, rgba(148, 163, 184, ${dotOpacity}) ${dotSize}px, transparent ${dotSize}px)`,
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

            return (
              <div 
                key={item.id}
                className={`absolute group ${drawingMode || item.type === 'draw' || item.type === 'arrow' ? 'pointer-events-none' : ''}`}
                style={{ transform: `translate(${item.x}px, ${item.y}px)` }}
                onPointerDown={(e) => handleItemPointerDown(e, item)}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  tool.onDoubleClick(item, { isSelected, isEditing, setEditing: (state) => setEditingItemId(state ? item.id : null), setDrawingMode, updateItemData });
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
                  drawingMode,
                  allItems: items,
                  setEditing: (state) => setEditingItemId(state ? item.id : null),
                  updateItemData,
                  onResizeStart: handleResizePointerDown,
                  onLinkStart: handleLinkPointerDown,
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
                  stroke={s.color || '#334155'}
                  strokeWidth={s.size || 4}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ))}
              <polyline
                ref={liveStrokeRef}
                fill="none"
                stroke={brushSettings.color}
                strokeWidth={brushSettings.size}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          )}
        </div>

      </div>

      {/* CUSTOM CONTEXT MENU */}
      {contextMenu.visible && (
        <>
          <div className="fixed inset-0 z-40" onPointerDown={() => setContextMenu({ ...contextMenu, visible: false })} onContextMenu={(e) => { e.preventDefault(); setContextMenu({ ...contextMenu, visible: false }); }} />
          <div 
            className="fixed z-50 bg-white border border-gray-200 rounded-lg shadow-xl py-1 min-w-[160px] text-sm text-gray-700"
            style={{ left: Math.min(contextMenu.x, window.innerWidth - 160), top: Math.min(contextMenu.y, window.innerHeight - 200) }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            {contextMenu.itemId ? (
              <>
                <div className="relative group">
                  <button className="w-full text-left px-4 py-2 hover:bg-gray-100 flex items-center justify-between">
                    <div className="flex items-center space-x-2"><Layers size={16} className="text-gray-400" /> <span>Send to</span></div>
                    <ChevronRight size={14} className="text-gray-400" />
                  </button>
                  <div className="absolute left-full top-0 w-2 h-full bg-transparent" />
                  <div className="absolute left-[calc(100%+4px)] top-0 hidden group-hover:block bg-white border border-gray-200 rounded-lg shadow-xl py-1 min-w-[140px]">
                    <button className="w-full text-left px-4 py-2 hover:bg-gray-100 flex items-center space-x-2" onClick={() => { setItems(prev => { const selectedSet = new Set(selectedItemIds); return [...prev.filter(i => !selectedSet.has(i.id)), ...prev.filter(i => selectedSet.has(i.id))]; }); setContextMenu({ ...contextMenu, visible: false }); }}>
                      <BringToFront size={16} className="text-gray-400" /> <span>Front</span>
                    </button>
                    <button className="w-full text-left px-4 py-2 hover:bg-gray-100 flex items-center space-x-2" onClick={() => { setItems(prev => { const selectedSet = new Set(selectedItemIds); return [...prev.filter(i => selectedSet.has(i.id)), ...prev.filter(i => !selectedSet.has(i.id))]; }); setContextMenu({ ...contextMenu, visible: false }); }}>
                      <SendToBack size={16} className="text-gray-400" /> <span>Back</span>
                    </button>
                  </div>
                </div>
                <div className="h-px bg-gray-200 my-1" />
                <button className="w-full text-left px-4 py-2 hover:bg-gray-100 flex items-center space-x-2" onClick={() => { setItems(prev => { let newItems = [...prev]; let newIds = []; const itemsToDuplicate = prev.filter(i => selectedItemIds.includes(i.id)); itemsToDuplicate.forEach(item => { const duplicatedItem = { ...item, id: crypto.randomUUID() }; duplicatedItem.x = item.x + GRID_SIZE; duplicatedItem.y = item.y + GRID_SIZE; newItems.push(duplicatedItem); newIds.push(duplicatedItem.id); }); setSelectedItemIds(newIds); return newItems; }); setContextMenu({ ...contextMenu, visible: false }); }}>
                  <Copy size={16} className="text-gray-400" /> <span>Duplicate</span>
                </button>
                <div className="h-px bg-gray-200 my-1" />
                <button className="w-full text-left px-4 py-2 hover:bg-red-50 text-red-600 flex items-center space-x-2" onClick={() => { 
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
                <div className="px-4 py-2 text-xs font-semibold text-gray-400 uppercase tracking-wider border-b border-gray-100 mb-1">Board Actions</div>
                <button className="w-full text-left px-4 py-2 hover:bg-gray-100 flex items-center space-x-2" onClick={() => { setTransform({ x: 0, y: 0, scale: 1 }); setContextMenu({ ...contextMenu, visible: false }); }}>
                  <BringToFront size={16} className="text-gray-400" /> <span>Reset View</span>
                </button>
              </>
            )}
          </div>
        </>
      )}

    </div>
  );
}