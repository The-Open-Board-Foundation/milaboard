import {
  BringToFront, Check, ChevronRight, Copy, Layers, Palette, SendToBack, Trash2
} from 'lucide-react';
import { contextMenuCreatables } from '../tools/registry.jsx';

const BOARD_BG_SWATCHES = ['#292929', '#f4f4f0', '#313f4a', '#353535', '#4f4f4f'];

const ctxRowHover = {
  style: { backgroundColor: 'transparent' },
  onMouseEnter: (e) => { e.currentTarget.style.backgroundColor = 'var(--mila-ctx-hover)'; },
  onMouseLeave: (e) => { e.currentTarget.style.backgroundColor = 'transparent'; }
};

const Kbd = ({ children }) => (
  <span className="rounded-[2px] px-[6px] py-[2px]" style={{ backgroundColor: 'var(--mila-ctx-kbd-bg)' }}>{children}</span>
);

const CtxDivider = ({ margin = 5 }) => (
  <div className="h-px" style={{ backgroundColor: 'var(--mila-ctx-divider)', margin: `${margin}px 0` }} />
);

// Right-click menu for the board. Renders the item menu when an item was
// clicked, otherwise the canvas menu (whose "New X" entries come from the
// tool registry).
export default function BoardContextMenu({
  contextMenu,
  contextItem,
  boardIconOptions,
  boardColorOptions,
  boardBackgroundColor,
  gridStyle,
  onClose,
  onUpdateItemData,
  onSendToFront,
  onSendToBack,
  onDuplicate,
  onDelete,
  onSelectAll,
  onCreateItem,
  onCreateLine,
  onSetBoardBackground,
  onToggleDotGrid
}) {
  return (
    <>
      <div className="fixed inset-0 z-40" onPointerDown={onClose} onContextMenu={(e) => { e.preventDefault(); onClose(); }} />
      <div
        className={contextMenu.itemId ? 'fixed z-50 bg-menu border border-menu-border rounded-lg shadow-xl py-1 min-w-[160px] text-sm text-menu-text' : 'fixed z-50 text-white'}
        style={{
          left: Math.min(contextMenu.x, window.innerWidth - (contextMenu.itemId ? 260 : 239) - 8),
          top: Math.min(contextMenu.y, window.innerHeight - (contextMenu.itemId ? 260 : 330) - 8)
        }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {contextMenu.itemId ? (
          <>
            {contextItem?.type === 'board' && (
              <>
                <div className="px-3 py-2 space-y-3 min-w-[220px]">
                  <label className="block">
                    <span className="text-xs font-semibold text-menu-muted uppercase tracking-wider">Title</span>
                    <input
                      className="mt-1 w-full rounded border border-menu-border bg-menu-input px-2 py-1.5 text-sm text-menu-text outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/50"
                      value={contextItem.data.label || ''}
                      onChange={(e) => onUpdateItemData(contextItem.id, { ...contextItem.data, label: e.target.value })}
                    />
                  </label>
                  <div>
                    <div className="text-xs font-semibold text-menu-muted uppercase tracking-wider mb-2 flex items-center gap-1.5">
                      <Palette size={13} /> Color
                    </div>
                    <div className="grid grid-cols-8 gap-1.5">
                      {boardColorOptions.map(color => (
                        <button
                          key={color}
                          className={`w-6 h-6 rounded-full border shadow-sm hover:scale-110 transition-transform ${contextItem.data.color === color ? 'ring-2 ring-blue-400 ring-offset-1 border-transparent' : 'border-menu-border'}`}
                          style={{ backgroundColor: color }}
                          onClick={() => onUpdateItemData(contextItem.id, { ...contextItem.data, color })}
                          title={color}
                        />
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-menu-muted uppercase tracking-wider mb-2">Icon</div>
                    <div className="grid grid-cols-4 gap-1.5">
                      {boardIconOptions.map(option => {
                        const Icon = option.icon;
                        return (
                          <button
                            key={option.value}
                            className={`h-8 rounded border flex items-center justify-center hover:bg-menu-hover ${contextItem.data.icon === option.value ? 'border-blue-400 bg-blue-50 text-blue-600 dark:border-blue-500 dark:bg-blue-950/40 dark:text-blue-400' : 'border-menu-border text-menu-muted'}`}
                            onClick={() => onUpdateItemData(contextItem.id, { ...contextItem.data, icon: option.value })}
                            title={option.label}
                          >
                            <Icon size={16} />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
                <div className="h-px bg-menu-border my-1" />
              </>
            )}
            <div className="relative group">
              <button className="w-full text-left px-4 py-2 hover:bg-menu-hover flex items-center justify-between">
                <div className="flex items-center space-x-2"><Layers size={16} className="text-menu-muted" /> <span className="text-menu-text">Send to</span></div>
                <ChevronRight size={14} className="text-menu-muted" />
              </button>
              <div className="absolute left-full top-0 w-2 h-full bg-transparent" />
              <div className="absolute left-[calc(100%+4px)] top-0 hidden group-hover:block bg-menu border border-menu-border rounded-lg shadow-xl py-1 min-w-[140px]">
                <button className="w-full text-left px-4 py-2 hover:bg-menu-hover flex items-center space-x-2 text-menu-text" onClick={onSendToFront}>
                  <BringToFront size={16} className="text-menu-muted" /> <span>Front</span>
                </button>
                <button className="w-full text-left px-4 py-2 hover:bg-menu-hover flex items-center space-x-2 text-menu-text" onClick={onSendToBack}>
                  <SendToBack size={16} className="text-menu-muted" /> <span>Back</span>
                </button>
              </div>
            </div>
            <div className="h-px bg-menu-border my-1" />
            <button className="w-full text-left px-4 py-2 hover:bg-menu-hover flex items-center space-x-2 text-menu-text" onClick={onDuplicate}>
              <Copy size={16} className="text-menu-muted" /> <span>Duplicate</span>
            </button>
            <div className="h-px bg-menu-border my-1" />
            <button className="w-full text-left px-4 py-2 hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400 flex items-center space-x-2" onClick={onDelete}>
              <Trash2 size={16} /> <span>Delete</span>
            </button>
          </>
        ) : (
          <div className="w-[239px] overflow-visible rounded-[2px] py-[5px] text-[14px] leading-none" style={{ backgroundColor: 'var(--mila-ctx-bg)', borderColor: 'var(--mila-ctx-border)', borderWidth: 1, borderStyle: 'solid', color: 'var(--mila-ctx-text)', boxShadow: '0 12px 28px rgba(0,0,0,0.45)' }}>
            <button className="flex h-[26px] w-full items-center justify-between px-[16px] text-left transition-colors" {...ctxRowHover} onClick={onClose}>
              <span>Undo</span>
              <span className="flex items-center gap-[4px] text-[12px] leading-none" style={{ opacity: 0.95 }}>
                <Kbd>Ctrl</Kbd><Kbd>Z</Kbd>
              </span>
            </button>
            <button className="flex h-[26px] w-full items-center justify-between px-[16px] text-left transition-colors" {...ctxRowHover} onClick={onSelectAll}>
              <span>Select All</span>
              <span className="flex items-center gap-[4px] text-[12px] leading-none" style={{ opacity: 0.95 }}>
                <Kbd>Ctrl</Kbd><Kbd>A</Kbd>
              </span>
            </button>
            <CtxDivider margin={4} />
            {contextMenuCreatables.map(entry => (
              <button
                key={entry.label}
                className="flex h-[24px] w-full items-center px-[16px] text-left transition-colors"
                {...ctxRowHover}
                onClick={() => (entry.type === 'line' ? onCreateLine() : onCreateItem(entry.type, entry.dataOverrides))}
              >
                {entry.label}
              </button>
            ))}
            <CtxDivider />
            <div className="group/background relative">
              <button className="flex h-[26px] w-full items-center justify-between px-[16px] text-left transition-colors" {...ctxRowHover}>
                <span>Change Board Background...</span>
                <ChevronRight size={14} fill="currentColor" strokeWidth={3} />
              </button>
              <div className="absolute left-full top-0 hidden h-full w-[8px] group-hover/background:block" />
              <div className="absolute left-[calc(100%+6px)] top-[-6px] hidden w-[220px] py-[6px] text-[14px] group-hover/background:block" style={{ backgroundColor: 'var(--mila-ctx-submenu-bg)', borderColor: 'var(--mila-ctx-border)', borderWidth: 1, borderStyle: 'solid', color: 'var(--mila-ctx-text)', boxShadow: '0 12px 28px rgba(0,0,0,0.45)' }}>
                <div className="flex h-[25px] items-center gap-[5px] px-[12px]">
                  {BOARD_BG_SWATCHES.map((color) => (
                    <button
                      key={color}
                      className={`h-[17px] w-[17px] border border-[#2f2f2f] ${boardBackgroundColor === color ? 'ring-2 ring-white ring-offset-1 ring-offset-[#545454]' : ''}`}
                      style={{ backgroundColor: color }}
                      onClick={() => onSetBoardBackground(color)}
                      title={color}
                    />
                  ))}
                </div>
                <label className="relative flex h-[27px] w-full cursor-pointer items-center px-[14px] text-left transition-colors" {...ctxRowHover}>
                  Choose Custom Color...
                  <input
                    type="color"
                    className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                    value={boardBackgroundColor}
                    onChange={(event) => onSetBoardBackground(event.target.value)}
                  />
                </label>
                <CtxDivider />
                <button className="flex h-[28px] w-full items-center justify-between px-[14px] text-left transition-colors" {...ctxRowHover} onClick={onToggleDotGrid}>
                  <span>Show Dot Grid</span>
                  {gridStyle === 'dots' && <Check size={15} strokeWidth={3} />}
                </button>
              </div>
            </div>
            <CtxDivider />
            <button className="flex h-[26px] w-full items-center px-[16px] text-left transition-colors" {...ctxRowHover} onClick={() => onCreateItem('note', { text: 'Image/File Placeholder' })}>
              New Image/File Placeholder
            </button>
          </div>
        )}
      </div>
    </>
  );
}
