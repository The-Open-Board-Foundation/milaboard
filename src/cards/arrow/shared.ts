import { boundedLabel } from '../../shared/domain/searchFields';
import { LINE_WEIGHTS, MAX_LINE_LABEL_LENGTH, getLineStyle } from '../../shared/domain/lineStyle';
import { isValidLineCurve } from '../../shared/domain/lineCurve';
import { isValidLineAnchor } from '../../shared/domain/lineEndpoints';
import { isFinitePoint, validOptionalBoolean, validAccentColor } from '../../shared/domain/cardValidation';
import type { ItemRecord, SharedCardDefinition } from '../../shared/cards/types';

const validateArrowEndpoint = (data: Record<string, unknown>, idField: string, pointField: string) => {
  const id = data[idField];
  const point = data[pointField];
  if (id !== undefined && id !== null) return typeof id === 'string' && id.length > 0 && (point === undefined || point === null);
  return isFinitePoint(point);
};

const validateArrowAppearance = (id: unknown, data: ItemRecord): string | null => {
  if (!validOptionalBoolean(data, 'endArrow')) return `Arrow ${id} has an invalid end arrow setting.`;
  if (!validOptionalBoolean(data, 'startArrow') || !validOptionalBoolean(data, 'lineLabelEnabled')) return `Arrow ${id} has an invalid line setting.`;
  if (data.lineStyle !== undefined && !(data.lineStyle === 'solid' || data.lineStyle === 'dashed')) return `Arrow ${id} has an invalid line style.`;
  if (data.lineWeight !== undefined && !(typeof data.lineWeight === 'number' && LINE_WEIGHTS.includes(data.lineWeight))) return `Arrow ${id} has an invalid line weight.`;
  if (!validAccentColor(data.color)) return `Arrow ${id} has an invalid color.`;
  if (data.lineLabel !== undefined && (typeof data.lineLabel !== 'string' || data.lineLabel.length > MAX_LINE_LABEL_LENGTH)) return `Arrow ${id} has an invalid label.`;
  return null;
};

const validateArrowData = (item: ItemRecord, data: ItemRecord): string | null => {
  const id = item.id || '';
  if (!validateArrowEndpoint(data, 'startId', 'startPoint') || !validateArrowEndpoint(data, 'endId', 'endPoint')) {
    return `Arrow ${id} must have valid start and end points.`;
  }
  for (const [anchor, endpoint] of [['startAnchor', 'startId'], ['endAnchor', 'endId']]) {
    if (data[anchor] !== undefined && (!data[endpoint] || !isValidLineAnchor(data[anchor]))) return `Arrow ${id} has an invalid ${anchor}.`;
  }
  if (data.cpOffset !== undefined && !isFinitePoint(data.cpOffset)) {
    return `Arrow ${id} has an invalid curve offset.`;
  }
  if (data.lineCurve !== undefined && !isValidLineCurve(data.lineCurve)) return `Arrow ${id} has invalid curve data.`;
  return validateArrowAppearance(id, data);
};

const card = {
  searchLabel: (_data, display) => boundedLabel(display()) || 'Line',
  searchParts: data => [data.label, data.title, data.text, getLineStyle(data).labelVisible ? data.lineLabel : null],
  type: 'arrow',
  surface: 'line',
  order: 130,
  domainOrder: 10,
  capabilities: { line: true },
  validateData: validateArrowData,
  validationPhase: 'beforeFields',
  geometry: { defaults: Object.freeze({ width: 120, height: 120 }) },
  toolbar: [
    { id: 'arrow', section: 'cards', order: 40, iconShape: 'medium' }
  ]
} as const satisfies SharedCardDefinition;

declare module '../../shared/cards/types' {
  interface CardModules { arrow: typeof card }
}

export default card;
