import { ID_PATTERN, isObject, isFinitePoint, validOptionalBoolean, isPositiveDimension, validDimension, DIMENSION_FIELDS } from '../../shared/domain/cardValidation';
import { getSafeItemDimension } from '../../shared/domain/cardDimensions';
import type { ItemRecord, SharedCardDefinition } from '../../shared/cards/types';

const validateDrawingSmoothing = (id: unknown, stroke: ItemRecord): string | null => {
  for (const field of ['thinning', 'smoothing', 'streamline']) {
    if (stroke[field] !== undefined && (typeof stroke[field] !== 'number' || !Number.isFinite(stroke[field]) || stroke[field] < 0 || stroke[field] > 1)) {
      return `Drawing ${id} has invalid ${field} settings.`;
    }
  }
  return null;
};

const validateDrawingStroke = (item: ItemRecord, stroke: unknown): string | null => {
  const id = item.id || '';
  if (!isObject(stroke) || !Array.isArray(stroke.points) || stroke.points.length === 0) return `Drawing ${id} has an invalid stroke.`;
  if (stroke.id !== undefined && (typeof stroke.id !== 'string' || !ID_PATTERN.test(stroke.id))) return `Drawing ${id} has an invalid stroke id.`;
  if (stroke.color !== undefined && typeof stroke.color !== 'string') return `Drawing ${id} has an invalid stroke color.`;
  if (!validDimension(stroke, 'size')) return `Drawing ${id} has an invalid stroke size.`;
  if (stroke.hasPressure !== undefined && typeof stroke.hasPressure !== 'boolean') return `Drawing ${id} has invalid pressure settings.`;
  const smoothingError = validateDrawingSmoothing(id, stroke);
  if (smoothingError) return smoothingError;
  if (!stroke.points.every((point: unknown) => isFinitePoint(point)
    && (point.pressure === undefined || (typeof point.pressure === 'number' && Number.isFinite(point.pressure) && point.pressure >= 0 && point.pressure <= 1)))) {
    return `Drawing ${id} has invalid stroke points.`;
  }
  return null;
};

const validateDrawingData = (item: ItemRecord, data: ItemRecord): string | null => {
  if (!validOptionalBoolean(data, 'sketch')) return `Drawing ${item.id || ''} has an invalid sketch setting.`;
  if (!validOptionalBoolean(data, 'scaleStrokes')) return `Drawing ${item.id || ''} has invalid stroke scaling.`;
  if (data.scaleStrokes === true && !(typeof data.width === 'number' && data.width > 2)) return `Drawing ${item.id || ''} must have a positive inner width.`;
  if (!DIMENSION_FIELDS.every(field => isPositiveDimension(data[field]))) {
    return `Drawing ${item.id || ''} must have positive dimensions.`;
  }
  if (!Array.isArray(data.strokes)) return `Drawing ${item.id || ''} strokes must be an array.`;
  for (const stroke of data.strokes) {
    const error = validateDrawingStroke(item, stroke);
    if (error) return error;
  }
  return null;
};

const card = {
  searchLabel: () => 'Drawing',
  type: 'draw',
  surface: 'raised',
  order: 120,
  domainOrder: 60,
  capabilities: { attachedComments: true },
  validateData: validateDrawingData,
  geometry: {
    column: ({ data, rowWidth, saved, getColumnSketchDimensions }) => data.sketch === true
      ? getColumnSketchDimensions(data, rowWidth)
      : { width: rowWidth, height: saved.height * rowWidth / saved.width },
    defaults: Object.freeze({ width: 100, height: 100 }),
    measure: (data, fallback) => {
      if (data.scaleStrokes !== true) return null;
      const width = Math.max(2.01, getSafeItemDimension(data.width, fallback.width));
      const originalWidth = getSafeItemDimension(data.originalWidth, fallback.width);
      const originalHeight = getSafeItemDimension(data.originalHeight, fallback.height);
      return { width, height: (width - 2) * originalHeight / originalWidth + 2 };
    }
  },
  toolbar: [
    { id: 'sketch', section: 'more', order: 90, iconShape: 'medium' }
  ]
} as const satisfies SharedCardDefinition;

declare module '../../shared/cards/types' {
  interface CardModules { draw: typeof card }
}

export default card;
