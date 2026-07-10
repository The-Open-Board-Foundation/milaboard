import { Eraser, Pen } from 'lucide-react';

const BRUSH_COLORS = ['#334155', '#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7'];
const BRUSH_SIZES = [2, 4, 8, 12, 16];

export default function DrawingToolbar({
  drawingMode,
  setDrawingMode,
  brushSettings,
  setBrushSettings,
  getAdaptiveColor,
  onDiscard,
  onSave
}) {
  const penDisabled = drawingMode.tool !== 'pen' ? 'opacity-50 pointer-events-none' : '';
  const toolButtonClass = (tool) => `p-2 rounded transition-colors ${
    drawingMode.tool === tool
      ? 'bg-orange-100 text-orange-600 dark:bg-orange-950/40 dark:text-orange-400'
      : 'hover:bg-menu-hover text-menu-text'
  }`;

  return (
    <div className="fixed bottom-6 left-1/2 -translate-x-1/2 bg-menu rounded-lg shadow-xl border border-menu-border p-2 flex items-center space-x-2 z-50 pointer-events-auto select-none">
      <button className={toolButtonClass('pen')} onClick={() => setDrawingMode({ ...drawingMode, tool: 'pen' })}>
        <Pen size={20} />
      </button>

      <div className={`relative group flex items-center justify-center p-2 rounded hover:bg-menu-hover cursor-pointer ${penDisabled}`}>
        <div className="w-5 h-5 rounded-full border border-menu-border shadow-inner" style={{ backgroundColor: getAdaptiveColor(brushSettings.color) }} />
        <div className="absolute bottom-full left-0 w-full h-4 bg-transparent" />
        <div className="absolute bottom-[calc(100%+4px)] left-1/2 -translate-x-1/2 hidden group-hover:flex flex-col bg-menu border border-menu-border shadow-xl rounded-lg p-2 space-y-2 mb-1">
          {BRUSH_COLORS.map(c => (
            <button
              key={c}
              onClick={(e) => { e.stopPropagation(); setBrushSettings(s => ({ ...s, color: c })); }}
              className={`w-6 h-6 rounded-full border shadow-sm transition-transform hover:scale-110 ${brushSettings.color === c ? 'ring-2 ring-blue-400 ring-offset-1 border-transparent' : 'border-menu-border'}`}
              style={{ backgroundColor: getAdaptiveColor(c) }}
            />
          ))}
        </div>
      </div>

      <div className={`relative group flex items-center justify-center p-2 rounded hover:bg-menu-hover cursor-pointer w-10 ${penDisabled}`}>
        <div className="rounded-full" style={{ width: Math.min(brushSettings.size, 16), height: Math.min(brushSettings.size, 16), backgroundColor: getAdaptiveColor(brushSettings.color) }} />
        <div className="absolute bottom-full left-0 w-full h-4 bg-transparent" />
        <div className="absolute bottom-[calc(100%+4px)] left-1/2 -translate-x-1/2 hidden group-hover:flex flex-col items-center bg-menu border border-menu-border shadow-xl rounded-lg p-3 space-y-3 mb-1">
          {BRUSH_SIZES.map(s => (
            <button
              key={s}
              onClick={(e) => { e.stopPropagation(); setBrushSettings(prev => ({ ...prev, size: s })); }}
              className={`rounded-full shadow-sm hover:scale-110 transition-transform ${brushSettings.size === s ? 'ring-2 ring-blue-400 ring-offset-1' : ''}`}
              style={{ width: s, height: s, backgroundColor: getAdaptiveColor(brushSettings.color) }}
            />
          ))}
        </div>
      </div>

      <button className={toolButtonClass('eraser')} onClick={() => setDrawingMode({ ...drawingMode, tool: 'eraser' })}>
        <Eraser size={20} />
      </button>
      <div className="w-px h-6 bg-menu-border mx-1" />
      <button className="px-4 py-2 text-sm font-medium hover:bg-menu-hover rounded text-menu-text" onClick={onDiscard}>Discard</button>
      <button className="px-5 py-2 text-sm font-medium bg-[#ec5f32] text-white hover:bg-orange-600 rounded shadow-sm" onClick={onSave}>Save</button>
    </div>
  );
}
