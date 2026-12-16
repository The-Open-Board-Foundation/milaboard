interface Point {
  x: number;
  y: number;
}

export const TOOLBAR_LINE_PREVIEW_SIZE = { width: 160, height: 32 };

export function getToolbarDragHotspot(type: string, width: number, height: number, scale: number): Point {
  // Native drag images use viewport pixels. Keep the anchors inside the
  // image at low zoom and center the icon on the small reference cards.
  const renderedWidth = width * scale;
  const renderedHeight = height * scale;
  const halfWidth = renderedWidth / 2;
  const halfHeight = renderedHeight / 2;
  if (type === 'arrow') return { x: Math.floor(halfWidth), y: Math.floor(halfHeight) };
  const icon = type === 'board' || type === 'shortcut' || type === 'document';
  const x = icon ? halfWidth : type === 'color' ? 35 : 30;
  const y = icon ? 49 * scale : type === 'color' ? 33 : 30;
  return { x: Math.floor(Math.min(x, halfWidth)), y: Math.floor(Math.min(y, halfHeight)) };
}
