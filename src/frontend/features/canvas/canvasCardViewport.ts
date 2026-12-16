import { createContext } from 'react';
import type { CanvasTransform, ResizeContext } from '../../tools/toolContext';

export const ViewportPositionContext = createContext<CanvasTransform | undefined>(undefined);
export const ViewportScaleContext = createContext<{ scale: number; resizeContext?: ResizeContext }>({ scale: 1 });
