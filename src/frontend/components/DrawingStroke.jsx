import { strokeCenterlinePath, strokePathData, strokePointsString } from '../lib/strokes.js';
import { roundDrawingNumber } from '../../shared/domain/drawingStrokes.js';

export default function DrawingStroke({ stroke, color = stroke.color || '#334155', scaleCompensation = 1, className = '' }) {
  const thinning = stroke.thinning;
  if (thinning === undefined) {
    return (
      <polyline
        points={strokePointsString(stroke)}
        fill="none"
        stroke={color}
        strokeWidth={(stroke.size || 4) * scaleCompensation}
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
      />
    );
  }
  if (thinning === 0) {
    return (
      <path
        d={strokeCenterlinePath(stroke)}
        fill="none"
        stroke={color}
        strokeWidth={roundDrawingNumber((stroke.size || 4) * scaleCompensation, 1)}
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
      />
    );
  }
  return <path d={strokePathData(stroke, { sizeScale: scaleCompensation })} fill={color} className={className} />;
}
