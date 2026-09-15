import { useCallback, useEffect, useRef } from 'react';
import { toolRegistry } from '../tools/registry.jsx';
import { keepRenderableArrows } from '../lib/items.js';
import { createId } from '../../shared/id.js';
import { clientToWorld, findTopItemAt, getItemSize as measureItem } from '../features/canvas/interactions/geometry.js';
import { isPointerOverElement as pointerOverElement } from '../features/canvas/interactions/dropZones.js';

// Owns the drag state machine and every pointer handler for the board canvas.
//
// Two properties matter for performance:
// - All handlers are identity-stable: they read live values through `latest`
//   instead of closing over state, so memoized children never re-render just
//   because a handler reference changed.
// - Move events only mutate refs (drawing) or are coalesced to one state
//   update per animation frame, instead of one per pointer event (which can
//   arrive at 120Hz+).
export function usePointerInteractions({
  // Owned by the caller so other hooks (e.g. autosave) can check whether an
  // interaction is in progress.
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
  onDragEnd
}) {
  const rafRef = useRef(0);
  const pendingMoveRef = useRef(null);

  // Live mirror of everything the stable handlers need to read.
  const latest = useRef(null);
  latest.current = {
    items,
    itemById: new Map(items.map((item) => [item.id, item])),
    selectedItemIds,
    transform,
    drawingMode,
    brushSettings,
    contextMenuVisible: contextMenu.visible,
    gridSize,
    snapToGrid,
    isDraggingOverTrash,
    isDraggingOverUnsorted,
    moveItemsToUnsorted,
    eraseStrokesAt,
    deleteItems
  };

  // Converts a pointer/client-space coordinate into board world space, undoing
  // the current pan/zoom transform.
  const toWorld = useCallback((e) => {
    return clientToWorld(e, boardRef.current.getBoundingClientRect(), latest.current.transform);
  }, [boardRef]);

  // An item's effective on-board size, falling back to the standard 5-grid-cell default.
  const getItemSize = useCallback((item) => measureItem(item, latest.current.gridSize), []);

  // Topmost item whose bounding box contains (worldX, worldY) and passes `predicate`.
  const findItemAt = useCallback((worldX, worldY, predicate) => (
    findTopItemAt(latest.current.items, worldX, worldY, latest.current.gridSize, predicate)
  ), []);

  const clearTodoDropIndicator = useCallback(() => {
    document.querySelectorAll('[data-todo-drop-position]').forEach(element => {
      element.removeAttribute('data-todo-drop-position');
    });
  }, []);

  const showTodoDropIndicator = useCallback((todoId, clientY) => {
    clearTodoDropIndicator();
    if (!todoId) return;
    const rows = [...document.querySelectorAll('[data-todo-owner-id]')]
      .filter(row => row.getAttribute('data-todo-owner-id') === todoId);
    if (rows.length === 0) return;
    let targetRow = rows[0];
    let targetRect = targetRow.getBoundingClientRect();
    let targetDistance = Math.abs(clientY - (targetRect.top + targetRect.height / 2));
    rows.slice(1).forEach(row => {
      const rect = row.getBoundingClientRect();
      const distance = Math.abs(clientY - (rect.top + rect.height / 2));
      if (distance < targetDistance) {
        targetRow = row;
        targetRect = rect;
        targetDistance = distance;
      }
    });
    targetRow.setAttribute(
      'data-todo-drop-position',
      clientY < targetRect.top + targetRect.height / 2 ? 'before' : 'after'
    );
  }, [clearTodoDropIndicator]);

  const handlePointerDown = useCallback((e) => {
    if (e.button !== 0 && e.button !== 1) return;

    const { drawingMode, contextMenuVisible, selectedItemIds } = latest.current;
    const { x: worldX, y: worldY } = toWorld(e);

    if (drawingMode) {
      if (e.button !== 0) return;
      e.stopPropagation();
      if (drawingMode.tool === 'pen') {
        livePointsRef.current = [{ x: worldX, y: worldY }];
        if (liveStrokeRef.current) liveStrokeRef.current.setAttribute('points', `${worldX},${worldY}`);
        dragState.current = { type: 'drawing' };
      } else if (drawingMode.tool === 'eraser') {
        dragState.current = { type: 'erasing' };
        latest.current.eraseStrokesAt(worldX, worldY);
      }
      return;
    }

    if (e.button === 1) {
      e.preventDefault();
      dragState.current = { type: 'pan', startX: e.clientX, startY: e.clientY };
      setCursorMode('grabbing');
      return;
    }

    if (selectedItemIds.length > 0) setSelectedItemIds([]);
    setEditingItemId(null);
    if (contextMenuVisible) closeContextMenu();
    setNestedSelection?.(null);

    setSelectionBox({ startX: worldX, startY: worldY, endX: worldX, endY: worldY });
    dragState.current = { type: 'marquee', startX: worldX, startY: worldY };
  }, [toWorld, setSelectedItemIds, setNestedSelection, setEditingItemId, closeContextMenu, setSelectionBox, setCursorMode, liveStrokeRef, livePointsRef]);

  const handleItemPointerDown = useCallback((e, item) => {
    const { drawingMode, contextMenuVisible, items } = latest.current;
    if (e.button !== 0 || drawingMode) return;
    // The item is draggable, so prevent the browser from selecting or
    // starting a native drag of text beneath the pointer. Editing controls
    // stop propagation before this handler and keep their normal behavior.
    e.preventDefault();
    e.stopPropagation();
    if (contextMenuVisible) closeContextMenu();
    setNestedSelection?.(null);

    let dragIds = latest.current.selectedItemIds;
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

    // Locked items can still be selected, just not dragged. Other selected
    // (unlocked) items in a multi-select still move.
    const draggedItemsData = items
      .filter(i => dragIds.includes(i.id) && !i.data.locked)
      .map(i => {
        const { w, h } = getItemSize(i);
        return { id: i.id, startX: i.x, startY: i.y, width: w, height: h };
      });

    if (draggedItemsData.length === 0) return;

    dragState.current = {
      type: 'drag',
      startX: e.clientX,
      startY: e.clientY,
      items: draggedItemsData,
      hasDuplicated: false
    };
  }, [closeContextMenu, setSelectedItemIds, setNestedSelection, getItemSize]);

  // Picking up a card inside a column: becomes a real drag once the pointer moves
  const handleCardPointerDown = useCallback((e, containerItem, card, draggedPart) => {
    if (e.button !== 0 || latest.current.drawingMode) return;
    // A card pickup becomes a board drag after the movement threshold. Do not
    // let the browser select the card's text during that pending drag.
    e.preventDefault();
    e.stopPropagation();
    if (latest.current.contextMenuVisible) closeContextMenu();
    dragState.current = {
      type: 'card_pickup',
      containerId: containerItem.id,
      containerType: containerItem.type,
      sourceCardId: draggedPart && containerItem.type === 'column' && card.type === 'todo' ? card.id : null,
      card: draggedPart || card,
      cardItem: draggedPart ? card : null,
      startX: e.clientX,
      startY: e.clientY
    };
  }, [closeContextMenu]);

  const handleResizePointerDown = useCallback((e, item) => {
    if (e.button !== 0) return;
    // Resizing must never create a native text selection from nearby content.
    e.preventDefault();
    e.stopPropagation();
    const { w, h } = getItemSize(item);
    dragState.current = {
      type: 'resize',
      itemId: item.id,
      startX: e.clientX,
      startY: e.clientY,
      startWidth: w,
      startHeight: h
    };
    setCursorMode('nwse-resize');
  }, [getItemSize, setCursorMode]);

  const handleLinkPointerDown = useCallback((e, item) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    dragState.current = { type: 'linking', startItemId: item.id, pointerId: e.pointerId };
    try {
      boardRef.current?.setPointerCapture(e.pointerId);
    } catch {
      // The link drag still works through normal bubbling if pointer capture is unavailable.
    }

    const { w, h } = getItemSize(item);
    const cx = item.x + w / 2;
    const cy = item.y + h / 2;
    const { x: worldX, y: worldY } = toWorld(e);

    if (liveLinkRef.current) liveLinkRef.current.setAttribute('d', `M ${cx},${cy} L ${worldX},${worldY}`);
  }, [boardRef, getItemSize, toWorld, liveLinkRef]);

  const handleArrowCurvePointerDown = useCallback((e, item) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    dragState.current = { type: 'curve_arrow', itemId: item.id, startX: e.clientX, startY: e.clientY };
  }, []);

  const handleArrowAnchorPointerDown = useCallback((e, item, anchor) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    setSelectedItemIds([item.id]);
    dragState.current = { type: 'anchor_arrow', itemId: item.id, anchor, pointerId: e.pointerId };
    try {
      boardRef.current?.setPointerCapture(e.pointerId);
    } catch {
      // Endpoint dragging continues through the board/window handlers without capture.
    }
  }, [setSelectedItemIds, boardRef]);

  const handleArrowMovePointerDown = useCallback((e, item) => {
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
  }, [setSelectedItemIds, boardRef]);

  // Applies the latest coalesced pointer position for the active drag.
  const processPointerMove = useCallback((move) => {
    const activeDrag = dragState.current;
    if (!activeDrag) return;

    const { transform, gridSize, snapToGrid } = latest.current;
    const dxWorld = (move.clientX - activeDrag.startX) / transform.scale;
    const dyWorld = (move.clientY - activeDrag.startY) / transform.scale;
    const { x: worldX, y: worldY } = toWorld(move);

    if (activeDrag.type === 'card_pickup') {
      // Small threshold so a click (to edit) doesn't yank the card out
      if (Math.abs(move.clientX - activeDrag.startX) + Math.abs(move.clientY - activeDrag.startY) < 6) return;
      const card = activeDrag.card;
      setNestedSelection?.(null);
      const isTodoTask = activeDrag.containerType === 'todo' || activeDrag.cardItem?.type === 'todo';
      const type = isTodoTask ? 'todo' : (card.type || 'note');
      const sourceContainer = latest.current.itemById.get(activeDrag.containerId);
      const sourceCard = activeDrag.sourceCardId && sourceContainer?.type === 'column'
        ? (sourceContainer.data.cards || []).find(c => c.id === activeDrag.sourceCardId)
        : null;
      const data = isTodoTask
        ? {
            ...toolRegistry.todo.getInitialData(),
            tasks: [{ ...card }],
            width: sourceCard?.data?.width || sourceContainer?.data.width || toolRegistry.todo.getInitialData().width
          }
        : (card.data || { ...toolRegistry.note.getInitialData(), text: card.text || '' });
      const { w, h } = getItemSize({ data });
      const x = worldX - w / 2;
      const y = worldY - h / 2;
      const draggedItemId = isTodoTask ? createId() : card.id;
      setItems(prev => prev
        .map(i => {
          if (i.id !== activeDrag.containerId) return i;
          if (!isTodoTask) return { ...i, data: { ...i.data, cards: (i.data.cards || []).filter(c => c.id !== card.id) } };
          if (activeDrag.sourceCardId) {
            return {
              ...i,
              data: {
                ...i.data,
                cards: (i.data.cards || []).map(source => {
                  if (source.id !== activeDrag.sourceCardId) return source;
                  const remainingTasks = (source.data?.tasks || []).filter(task => task.id !== card.id);
                  return {
                    ...source,
                    data: {
                      ...source.data,
                      tasks: remainingTasks.length
                        ? remainingTasks
                        : [{ id: createId(), text: '', completed: false }]
                    }
                  };
                })
              }
            };
          }
          const remainingTasks = (i.data.tasks || []).filter(task => task.id !== card.id);
          return {
            ...i,
            data: {
              ...i.data,
              tasks: remainingTasks.length
                ? remainingTasks
                : [{ id: createId(), text: '', completed: false }]
            }
          };
        })
        .concat([{ id: draggedItemId, type, x, y, data }]));
      setSelectedItemIds([draggedItemId]);
      dragState.current = {
        type: 'drag',
        startX: move.clientX,
        startY: move.clientY,
        items: [{ id: draggedItemId, startX: x, startY: y, width: w, height: h }],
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

      const newSelectedIds = latest.current.items.filter(item => {
        const w = item.data.width || gridSize;
        const h = item.data.height || gridSize;
        return !(item.x > maxX || item.x + w < minX || item.y > maxY || item.y + h < minY);
      }).map(i => i.id);

      // Only publish a new selection when membership actually changed
      const prevIds = latest.current.selectedItemIds;
      if (newSelectedIds.length !== prevIds.length || newSelectedIds.some((id, index) => id !== prevIds[index])) {
        setSelectedItemIds(newSelectedIds);
      }
      return;
    }

    if (activeDrag.type === 'linking') {
      if (liveLinkRef.current) {
        const startItem = latest.current.itemById.get(activeDrag.startItemId);
        if (startItem) {
          const { w, h } = getItemSize(startItem);
          const cx = startItem.x + w / 2;
          const cy = startItem.y + h / 2;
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
      dragState.current.startX = move.clientX;
      dragState.current.startY = move.clientY;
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
      const dx = move.clientX - activeDrag.startX;
      const dy = move.clientY - activeDrag.startY;
      setTransform(prev => ({ ...prev, x: prev.x + dx, y: prev.y + dy }));
      dragState.current.startX = move.clientX;
      dragState.current.startY = move.clientY;

    } else if (activeDrag.type === 'drag') {
      const trashEl = document.getElementById('sidebar-trash');
      if (trashEl) {
        const rect = trashEl.getBoundingClientRect();
        const isOver = move.clientX >= rect.left && move.clientX <= rect.right &&
                       move.clientY >= rect.top && move.clientY <= rect.bottom;
        setIsDraggingOverTrash(isOver);
      }

      // The unsorted pill (closed) or panel (open), whichever is rendered
      const unsortedEl = document.getElementById('unsorted-dropzone');
      if (unsortedEl) {
        const rect = unsortedEl.getBoundingClientRect();
        const isOver = move.clientX >= rect.left && move.clientX <= rect.right &&
                       move.clientY >= rect.top && move.clientY <= rect.bottom;
        setIsDraggingOverUnsorted(isOver);
      }

      // Highlight the column under the pointer that would absorb the dragged cards
      const draggedIds = new Set(activeDrag.items.map(d => d.id));
      const hasAbsorbable = latest.current.items.some(i => draggedIds.has(i.id) && i.type !== 'column' && i.type !== 'arrow');
      const hoverColumn = hasAbsorbable && findItemAt(worldX, worldY, i => i.type === 'column' && !draggedIds.has(i.id));
      const isDraggingTodo = latest.current.items.some(i => draggedIds.has(i.id) && i.type === 'todo');
      const hoverTodo = !hoverColumn && isDraggingTodo && findItemAt(worldX, worldY, i => i.type === 'todo' && !draggedIds.has(i.id));
      setDropTargetColumnId(hoverColumn?.id || hoverTodo?.id || null);
      showTodoDropIndicator(hoverTodo?.id || null, move.clientY);

      // Alt-drag duplicates the selection once, then keeps dragging the copies.
      // All dragState mutation and follow-up setState happens OUTSIDE the items
      // updater so the updater stays pure (StrictMode double-invokes updaters).
      if (move.altKey && !activeDrag.hasDuplicated) {
        activeDrag.hasDuplicated = true;
        const idPairs = activeDrag.items.map(dragItemInfo => ({ dragItemInfo, newId: createId() }));
        activeDrag.items = idPairs.map(({ dragItemInfo, newId }) => ({ ...dragItemInfo, id: newId }));
        setSelectedItemIds(idPairs.map(({ newId }) => newId));
        setItems(prev => {
          const duplicates = [];
          idPairs.forEach(({ dragItemInfo, newId }) => {
            const originalItem = prev.find(i => i.id === dragItemInfo.id);
            if (originalItem) duplicates.push({ ...originalItem, id: newId });
          });
          return [...prev, ...duplicates];
        });
      }

      setItems(prev => {
        const newItems = [...prev];
        activeDrag.items.forEach(dragItemInfo => {
          const targetX = dragItemInfo.startX + dxWorld;
          const targetY = dragItemInfo.startY + dyWorld;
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
  }, [toWorld, getItemSize, findItemAt, showTodoDropIndicator, setItems, setSelectedItemIds, setNestedSelection, setSelectionBox, setTransform, setIsDraggingOverTrash, setIsDraggingOverUnsorted, setDropTargetColumnId]);

  const handlePointerMove = useCallback((e) => {
    const activeDrag = dragState.current;
    if (!activeDrag) return;

    // Drawing/erasing keep full pointer fidelity: drawing only touches refs and
    // the live SVG node, and skipping eraser points could miss fast swipes.
    if (activeDrag.type === 'drawing') {
      const { x: worldX, y: worldY } = toWorld(e);
      livePointsRef.current.push({ x: worldX, y: worldY });
      if (liveStrokeRef.current) liveStrokeRef.current.setAttribute('points', livePointsRef.current.map(p => `${p.x},${p.y}`).join(' '));
      return;
    }
    if (activeDrag.type === 'erasing') {
      const { x: worldX, y: worldY } = toWorld(e);
      latest.current.eraseStrokesAt(worldX, worldY);
      return;
    }

    // Everything else updates React state: coalesce to one update per frame.
    pendingMoveRef.current = { clientX: e.clientX, clientY: e.clientY, altKey: e.altKey };
    if (!rafRef.current) {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = 0;
        const move = pendingMoveRef.current;
        pendingMoveRef.current = null;
        if (move && dragState.current) processPointerMove(move);
      });
    }
  }, [toWorld, processPointerMove, liveStrokeRef, livePointsRef]);

  // Applies any still-pending move so pointer-up logic sees final positions.
  const flushPendingMove = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    const move = pendingMoveRef.current;
    pendingMoveRef.current = null;
    if (move && dragState.current) processPointerMove(move);
  }, [processPointerMove]);

  // React's hover state may not have committed yet when pointerup follows the
  // final pointermove in the same frame. Hit-test the actual drop target at
  // release time so dropping does not depend on render timing.
  const isPointerOverElement = useCallback((elementId, e) => {
    return pointerOverElement(document.getElementById(elementId), e);
  }, []);

  const handlePointerUp = useCallback((e) => {
    flushPendingMove();
    const activeDrag = dragState.current;
    const { items, selectedItemIds, moveItemsToUnsorted, brushSettings, deleteItems } = latest.current;
    const droppedOnTrash = activeDrag?.type === 'drag' && isPointerOverElement('sidebar-trash', e);
    const droppedOnUnsorted = activeDrag?.type === 'drag' && isPointerOverElement('unsorted-dropzone', e);

    if (droppedOnTrash) {
      clearTodoDropIndicator();
      deleteItems(selectedItemIds);
      setIsDraggingOverTrash(false);
      setIsDraggingOverUnsorted(false);
      setDropTargetColumnId(null);
      dragState.current = null;
      setSelectionBox(null);
      setCursorMode('auto');
      return;
    }

    // Dropping onto the Unsorted pill/panel moves the dragged items there
    if (droppedOnUnsorted) {
      clearTodoDropIndicator();
      dragState.current = null;
      moveItemsToUnsorted?.(activeDrag.items.map((d) => d.id));
      onDragEnd?.();
      setIsDraggingOverUnsorted(false);
      setDropTargetColumnId(null);
      setSelectionBox(null);
      setCursorMode('auto');
      return;
    }

    // Dropping cards onto a column absorbs them
    if (activeDrag?.type === 'drag') {
      const { x: worldX, y: worldY } = toWorld(e);

      const draggedIds = new Set(activeDrag.items.map(i => i.id));
      // Any card type can live in a column except columns themselves and arrows
      const absorbable = items.filter(i => draggedIds.has(i.id) && i.type !== 'column' && i.type !== 'arrow');

      const targetColumn = absorbable.length > 0 && findItemAt(worldX, worldY, i => i.type === 'column' && !draggedIds.has(i.id));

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
      } else {
        // To-do cards absorb tasks from another to-do card. This is also how
        // a task pulled out of a list is returned to that list or moved into a
        // different one.
        const draggedTodos = absorbable.filter(item => item.type === 'todo');
        const targetTodo = draggedTodos.length > 0 && findItemAt(
          worldX,
          worldY,
          item => item.type === 'todo' && !draggedIds.has(item.id)
        );

        if (targetTodo) {
          const absorbedIds = new Set(draggedTodos.map(item => item.id));
          const incomingTasks = draggedTodos.flatMap(item => item.data.tasks || []);

          // Place the task at the row nearest the pointer, matching the visual
          // insertion point in the source app. Empty "Add a task..." rows are
          // placeholders and are replaced when a real task is dropped.
          const rowElements = [...document.querySelectorAll(`[data-todo-owner-id="${targetTodo.id}"]`)]
            .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
          let insertionIndex = rowElements.findIndex(row => e.clientY < row.getBoundingClientRect().top + row.getBoundingClientRect().height / 2);

          setItems(prev => keepRenderableArrows(prev
            .filter(item => !absorbedIds.has(item.id))
            .map(item => {
              if (item.id !== targetTodo.id) return item;
              const existingTasks = item.data.tasks || [];
              if (insertionIndex < 0) insertionIndex = existingTasks.length;
              insertionIndex = Math.min(insertionIndex, existingTasks.length);
              const nextTasks = [...existingTasks];
              nextTasks.splice(insertionIndex, 0, ...incomingTasks);
              return { ...item, data: { ...item.data, tasks: nextTasks } };
            })));
          setSelectedItemIds([targetTodo.id]);
        }
      }

      // Items followed the pointer freely during the drag; settle them onto the grid now.
      const { snapToGrid } = latest.current;
      setItems(prev => {
        const snapped = prev.map(i =>
          draggedIds.has(i.id) ? { ...i, x: snapToGrid(i.x), y: snapToGrid(i.y) } : i
        );
        // Array order is stacking order: bump dragged items to the end so they
        // render on top. Arrows are left in place so connector lines don't jump
        // above cards.
        const stay = snapped.filter(i => !draggedIds.has(i.id) || i.type === 'arrow');
        const raised = snapped.filter(i => draggedIds.has(i.id) && i.type !== 'arrow');
        return [...stay, ...raised];
      });
    }

    if (activeDrag?.type === 'linking') {
      const { x: worldX, y: worldY } = toWorld(e);

      const targetItem = findItemAt(worldX, worldY, i => i.id !== activeDrag.startItemId && i.type !== 'arrow');

      const arrowId = createId();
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
      const { x: worldX, y: worldY } = toWorld(e);

      const targetItem = findItemAt(worldX, worldY, i => i.type !== 'arrow');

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
            id: createId(), points: finalPoints, color: brushSettings.color, size: brushSettings.size
          }]
        }));
      }
      livePointsRef.current = [];
      if (liveStrokeRef.current) liveStrokeRef.current.setAttribute('points', '');
    }

    dragState.current = null;
    onDragEnd?.();
    setSelectionBox(null);
    setCursorMode('auto');
    setIsDraggingOverTrash(false);
    setIsDraggingOverUnsorted(false);
    setDropTargetColumnId(null);
    clearTodoDropIndicator();
  }, [flushPendingMove, isPointerOverElement, toWorld, findItemAt, clearTodoDropIndicator, setItems, setSelectedItemIds, setSelectionBox, setCursorMode, setIsDraggingOverTrash, setIsDraggingOverUnsorted, setDropTargetColumnId, setDrawingMode, onDragEnd, boardRef, liveLinkRef, liveStrokeRef, livePointsRef]);

  // Drags that must keep tracking outside the canvas element: link/arrow drags
  // (pointer capture can miss fast drags) and item drags, which need to reach
  // overlays that paint above the canvas (sidebar trash, unsorted panel);
  // their events bubble to window, not through the canvas.
  const isWindowTracked = useCallback(() => {
    const type = dragState.current?.type;
    return type === 'linking' || type === 'anchor_arrow' || type === 'move_arrow'
      || type === 'drag' || type === 'card_pickup';
  }, [dragState]);

  // The canvas ends most interactions when the pointer leaves it, but
  // window-tracked drags survive the crossing (that's the whole point).
  const handlePointerLeave = useCallback((e) => {
    if (!isWindowTracked()) handlePointerUp(e);
  }, [isWindowTracked, handlePointerUp]);

  useEffect(() => {
    const handleWindowPointerMove = (e) => { if (isWindowTracked()) handlePointerMove(e); };
    const handleWindowPointerUp = (e) => { if (isWindowTracked()) handlePointerUp(e); };

    window.addEventListener('pointermove', handleWindowPointerMove);
    window.addEventListener('pointerup', handleWindowPointerUp);
    window.addEventListener('pointercancel', handleWindowPointerUp);

    return () => {
      window.removeEventListener('pointermove', handleWindowPointerMove);
      window.removeEventListener('pointerup', handleWindowPointerUp);
      window.removeEventListener('pointercancel', handleWindowPointerUp);
    };
  }, [isWindowTracked, handlePointerMove, handlePointerUp]);

  useEffect(() => () => cancelAnimationFrame(rafRef.current), []);

  return {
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
  };
}
