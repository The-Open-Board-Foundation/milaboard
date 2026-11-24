import { NOTE_DEFAULT_MIN_HEIGHT_GU, NOTE_MULTILINE_MIN_HEIGHT_GU, NOTE_RESIZE_PADDING_GU } from '../../../shared/domain/itemGeometry';

export const measureNoteResizeContent = (target: any, zoomScale: any, interfaceScale: any, transparent = false) => {
  const card = target?.matches?.('.mila-canvas-note')
    ? target
    : target?.closest?.('.mila-canvas-note') || target?.querySelector?.('.mila-canvas-note');
  if (!card) return null;
  const scale = Number.isFinite(zoomScale) && zoomScale > 0 ? zoomScale : 1;
  const uiScale = Number.isFinite(interfaceScale) && interfaceScale > 0 ? interfaceScale : 1;
  const content = card.querySelector('.note-rich-editor, .note-rich-content');
  if (!content) return null;
  const contentRect = content.getBoundingClientRect();
  const contentHeight = contentRect.height / scale * uiScale;
  const nativeGrid = 10 * uiScale;
  const editorHeight = contentHeight - NOTE_RESIZE_PADDING_GU * nativeGrid;
  return {
    contentHeight,
    minimumHeightGU: editorHeight > 3.3 * nativeGrid && !transparent
      ? NOTE_MULTILINE_MIN_HEIGHT_GU
      : NOTE_DEFAULT_MIN_HEIGHT_GU
  };
};

