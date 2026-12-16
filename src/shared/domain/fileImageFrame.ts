export const isValidImageAspectRatio = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

export function getFileImageFrameRatio(data: { imageAspectRatio?: unknown; imageFrameAspectRatio?: unknown }) {
  if (!isValidImageAspectRatio(data.imageAspectRatio)) return undefined;
  return isValidImageAspectRatio(data.imageFrameAspectRatio) ? data.imageFrameAspectRatio : data.imageAspectRatio;
}

/** Choose a whole-grid height while keeping the original image width and bytes. */
export function getGridImageFrameRatio(width: number, imageRatio: number, gridSize: number | undefined) {
  if (!isValidImageAspectRatio(gridSize) || ![width, imageRatio].every(isValidImageAspectRatio)) return null;
  const height = width / imageRatio;
  if (!Number.isFinite(height) || height < gridSize || width < gridSize) return null;
  const frameHeight = Math.max(gridSize, Math.round(height / gridSize) * gridSize);
  return frameHeight === height ? null : width / frameHeight;
}
