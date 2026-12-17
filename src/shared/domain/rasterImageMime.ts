export const RASTER_MIME_TYPES = new Set<string>(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);

export const isRasterImageMime = (value: unknown) => {
  if (typeof value !== 'string') return false;
  return RASTER_MIME_TYPES.has(value.split(';', 1)[0].trim().toLowerCase());
};
