const STROKE_SIZES = Object.freeze({ SMALL: 4, MEDIUM: 8, LARGE: 16, EXTRA_LARGE: 32 });

/** Match native decimal rounding by shifting the exponent before rounding. */
export const roundDrawingNumber = (value: number, precision = 0) => {
  if (!Number.isFinite(value) || !Number.isFinite(precision)) return value;
  const places = Math.max(-292, Math.min(292, Math.trunc(precision)));
  const [coefficient, exponent = '0'] = `${value}e`.split('e');
  const shifted = Math.round(Number(`${coefficient}e${Number(exponent) + places}`));
  if (!Number.isFinite(shifted)) return value;
  const [roundedCoefficient, roundedExponent = '0'] = `${shifted}e`.split('e');
  const result = Number(`${roundedCoefficient}e${Number(roundedExponent) - places}`);
  return Number.isFinite(result) ? result : value;
};

const isFinitePressure = (value: number) => Number.isFinite(value) && value >= 0 && value <= 1;
const hasPointPressure = (point: { x: number; y: number; pressure?: number }) => typeof point?.pressure === 'number' && isFinitePressure(point.pressure) && point.pressure > 0;

/** Return rounded stylus pressure, or zero for non-pen and invalid input. */
export const getDrawingPressure = (event: { pointerType?: string; pressure: number } | null | undefined) => {
  if (event?.pointerType !== 'pen' || !Number.isFinite(event.pressure)) return 0;
  const bounded = Math.max(0, Math.min(1, event.pressure));
  return roundDrawingNumber(bounded, 2);
};

const normalizeCapturedPoint = (point: { x: number; y: number; pressure?: number }) => ({
  ...point,
  x: roundDrawingNumber(point.x, 1),
  y: roundDrawingNumber(point.y, 1)
});

export const getInkParameters = ({ strokeSize, hasPressure, inkEffect }: { strokeSize: number; hasPressure: boolean; inkEffect: boolean }) => {
  let thinning = inkEffect && strokeSize !== STROKE_SIZES.EXTRA_LARGE ? 0.6 : 0;
  let smoothing = 0.5;
  let streamline = 0.5;

  if (inkEffect && hasPressure) {
    if (strokeSize === STROKE_SIZES.SMALL) thinning = 0.5;
    else if (strokeSize === STROKE_SIZES.LARGE) thinning = 0.7;

    if (strokeSize > STROKE_SIZES.MEDIUM) smoothing = 0.1;
    if (strokeSize > STROKE_SIZES.LARGE) streamline = 0.1;
  }

  return { thinning, smoothing, streamline };
};

/**
 * Create an ink-aware stroke while keeping its parameters stable as points arrive.
*/
export const createDrawingStroke = ({
  id,
  point,
  color,
  strokeSize = STROKE_SIZES.MEDIUM,
  inkEffect = true
}: { id?: string, point?: { x: number, y: number, pressure?: number }, color?: string, strokeSize?: number, inkEffect?: boolean } = {}) => {
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
  const size = Number.isFinite(strokeSize) && strokeSize > 0 ? strokeSize : STROKE_SIZES.MEDIUM;
  const enabled = inkEffect === true;
  const effectiveSize = enabled || size === STROKE_SIZES.EXTRA_LARGE ? size : size / 2;
  const hasPressure = enabled && hasPointPressure(point);
  return {
    ...(typeof id === 'string' ? { id } : {}),
    points: [normalizeCapturedPoint(point)],
    ...(typeof color === 'string' ? { color } : {}),
    size: effectiveSize,
    ...getInkParameters({ strokeSize: size, hasPressure, inkEffect: enabled }),
    hasPressure
  };
};

/** Append a distinct point and keep the stroke's begin-time ink parameters. */
export const appendDrawingPoint = <T extends { points: { x: number; y: number; pressure?: number }[]; hasPressure?: boolean }>(stroke: T, point: { x: number; y: number; pressure?: number }) => {
  if (!stroke || !Array.isArray(stroke.points) || !point
    || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return stroke;
  const capturedPoint = normalizeCapturedPoint(point);
  const last = stroke.points[stroke.points.length - 1];
  if (last && last.x === capturedPoint.x && last.y === capturedPoint.y) return stroke;
  return {
    ...stroke,
    points: [...stroke.points, capturedPoint],
    hasPressure: stroke.hasPressure === true || hasPointPressure(point)
  };
};
