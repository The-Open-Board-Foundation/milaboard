import { getItemAccentColor } from './itemColor';

export const LINE_WEIGHTS = Object.freeze([1, 2, 4]);
export const MAX_LINE_LABEL_LENGTH = 2000;

// Old lines only stored the end arrow. Missing fields retain their original
// appearance while all newer controls use the same normalized values.
export function getLineStyle(data: Record<string, unknown> = {}) {
  return {
    startArrow: data.startArrow === true,
    endArrow: data.endArrow !== false,
    dashed: data.lineStyle === 'dashed',
    weight: typeof data.lineWeight === 'number' && LINE_WEIGHTS.includes(data.lineWeight) ? data.lineWeight : 2,
    color: getItemAccentColor(data.color),
    label: typeof data.lineLabel === 'string' ? data.lineLabel : '',
    labelVisible: data.lineLabelEnabled === true && typeof data.lineLabel === 'string' && Boolean(data.lineLabel.trim())
  };
}
