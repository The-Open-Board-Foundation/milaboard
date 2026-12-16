const MIN_TABLE_PREVIEW_SCALE = 0.72;

export function getTrashTablePreviewScale(width: number, availableWidth: number, interfaceScale = 1): number {
  const fitScale = availableWidth / (width * interfaceScale);
  return Math.min(1, Math.max(fitScale, MIN_TABLE_PREVIEW_SCALE / interfaceScale));
}
