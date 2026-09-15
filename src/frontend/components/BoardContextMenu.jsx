import {
  BringToFront, Check, ChevronRight, Copy, Layers, Palette, SendToBack, Trash2
} from 'lucide-react';
import { contextMenuCreatables } from '../tools/registry.jsx';
import { boardIconOptions, boardColorOptions } from '../lib/boardOptions.js';
import { formatRelativeTime } from '../lib/time.js';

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

// Context menu for a right-clicked board node — cut/copy/duplicate,
// rename, grouping, lock, z-order, the existing color/icon editor tucked
// into a submenu, and a "Created/Modified" footer.
function BoardNodeMenu({
  contextItem,
  userSettings,
  onUpdateItemData,
  onOpenInNewTab,
  onCut,
  onCopy,
  onDuplicate,
  onDelete,
  onRename,
  onGroupIntoColumn,
  onToggleLock,
  onSendToFront,
  onSendToBack,
  onCreateShortcut
}) {
  const data = contextItem.data;
  const createdLabel = data.createdAt ? `Created by you ${formatRelativeTime(data.createdAt)}` : 'Created by you';
  const modifiedMs = data.modifiedAt ?? data.createdAt;
  const modifiedLabel = modifiedMs ? `Last modified ${formatRelativeTime(modifiedMs)}` : null;

  return (
    <div className="w-[256px] overflow-visible rounded-[2px] py-[5px] text-[14px] leading-none" style={{ backgroundColor: 'var(--mila-ctx-bg)', borderColor: 'var(--mila-ctx-border)', borderWidth: 1, borderStyle: 'solid', color: 'var(--mila-ctx-text)', boxShadow: '0 12px 28px rgba(0,0,0,0.45)' }}>
      <button className="flex h-[26px] w-full items-center px-[16px] text-left transition-colors" {...ctxRowHover} onClick={() => onOpenInNewTab(contextItem)}>
        Open in new tab
      </button>
      <CtxDivider margin={4} />
      <button className="flex h-[26px] w-full items-center justify-between px-[16px] text-left transition-colors" {...ctxRowHover} onClick={onCut}>
        <span>Cut</span>
        <span className="flex items-center gap-[4px] text-[12px] leading-none" style={{ opacity: 0.95 }}>
          <Kbd>Ctrl</Kbd><Kbd>X</Kbd>
        </span>
      </button>
      <button className="flex h-[26px] w-full items-center justify-between px-[16px] text-left transition-colors" {...ctxRowHover} onClick={onCopy}>
        <span>Copy</span>
        <span className="flex items-center gap-[4px] text-[12px] leading-none" style={{ opacity: 0.95 }}>
          <Kbd>Ctrl</Kbd><Kbd>C</Kbd>
        </span>
      </button>
      <button className="flex h-[26px] w-full items-center justify-between px-[16px] text-left transition-colors" {...ctxRowHover} onClick={onDuplicate}>
        <span>Duplicate</span>
        <span className="flex items-center gap-[4px] text-[12px] leading-none" style={{ opacity: 0.95 }}>
          <Kbd>Ctrl</Kbd><Kbd>D</Kbd>
        </span>
      </button>
      <button className="flex h-[26px] w-full items-center justify-between px-[16px] text-left transition-colors" {...ctxRowHover} onClick={onDelete}>
        <span>Move to Trash</span>
        <span className="flex items-center gap-[4px] text-[12px] leading-none" style={{ opacity: 0.95 }}>
          <Kbd>Backspace</Kbd>
        </span>
      </button>
      <CtxDivider margin={4} />
      <button className="flex h-[26px] w-full items-center justify-between px-[16px] text-left transition-colors" {...ctxRowHover} onClick={() => onRename(contextItem)}>
        <span>Rename</span>
        <span className="flex items-center gap-[4px] text-[12px] leading-none" style={{ opacity: 0.95 }}>
          <Kbd>Return</Kbd>
        </span>
      </button>
      <button className="flex h-[26px] w-full items-center px-[16px] text-left transition-colors" {...ctxRowHover} onClick={() => onCreateShortcut(contextItem)}>
        Create a shortcut to this board
      </button>
      <CtxDivider margin={4} />
      <button className="flex h-[26px] w-full items-center px-[16px] text-left transition-colors" {...ctxRowHover} onClick={onGroupIntoColumn}>
        Group into Column
      </button>
      <CtxDivider margin={4} />
      <button className="flex h-[26px] w-full items-center justify-between px-[16px] text-left transition-colors" {...ctxRowHover} onClick={onToggleLock}>
        <span>Lock Position</span>
        {data.locked && <Check size={15} strokeWidth={3} />}
      </button>
      <CtxDivider margin={4} />
      <button className="flex h-[26px] w-full items-center px-[16px] text-left transition-colors" {...ctxRowHover} onClick={onSendToFront}>
        Bring to Front
      </button>
      <button className="flex h-[26px] w-full items-center px-[16px] text-left transition-colors" {...ctxRowHover} onClick={onSendToBack}>
        Send to Back
      </button>
      <CtxDivider margin={4} />
      <div className="group/editicon relative">
        <button className="flex h-[26px] w-full items-center justify-between px-[16px] text-left transition-colors" {...ctxRowHover}>
          <span>Edit Icon &amp; Color</span>
          <ChevronRight size={14} fill="currentColor" strokeWidth={3} />
        </button>
        <div className="absolute left-full top-0 hidden h-full w-[8px] group-hover/editicon:block" />
        <div className="absolute left-[calc(100%+6px)] top-[-6px] hidden w-[220px] py-[10px] px-[12px] text-[14px] space-y-3 group-hover/editicon:block" style={{ backgroundColor: 'var(--mila-ctx-submenu-bg)', borderColor: 'var(--mila-ctx-border)', borderWidth: 1, borderStyle: 'solid', color: 'var(--mila-ctx-text)', boxShadow: '0 12px 28px rgba(0,0,0,0.45)' }}>
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider mb-2 flex items-center gap-1.5" style={{ opacity: 0.7 }}>
              <Palette size={13} /> Color
            </div>
            <div className="grid grid-cols-8 gap-1.5">
              {boardColorOptions.map(color => (
                <button
                  key={color}
                  className={`w-6 h-6 rounded-full border shadow-sm hover:scale-110 transition-transform ${data.color === color ? 'ring-2 ring-blue-400 ring-offset-1 border-transparent' : 'border-transparent'}`}
                  style={{ backgroundColor: color }}
                  onClick={() => onUpdateItemData(contextItem.id, { ...data, color })}
                  title={color}
                />
              ))}
            </div>
          </div>
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider mb-2" style={{ opacity: 0.7 }}>Icon</div>
            <div className="grid grid-cols-4 gap-1.5">
              {boardIconOptions.map(option => {
                const Icon = option.icon;
                return (
                  <button
                    key={option.value}
                    className={`h-8 rounded border flex items-center justify-center ${data.icon === option.value ? 'border-blue-400 bg-blue-500/10 text-blue-400' : 'border-transparent'}`}
                    style={{ backgroundColor: 'transparent' }}
                    onClick={() => onUpdateItemData(contextItem.id, { ...data, icon: option.value })}
                    title={option.label}
                  >
                    <Icon size={16} />
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
      <CtxDivider margin={4} />
      <button className="flex h-[26px] w-full items-center px-[16px] text-left cursor-default" style={{ opacity: 0.5 }} disabled>
        Convert to template
      </button>
      <CtxDivider margin={4} />
      <div className="flex items-start gap-[10px] px-[16px] py-[8px]">
        <div
          className="flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full text-[13px]"
          style={{ background: userSettings?.avatarColor || 'linear-gradient(135deg, #9ee7f2 0%, #d8fbff 100%)' }}
        >
          {userSettings?.avatarEmoji || userSettings?.initials || 'MU'}
        </div>
        <div className="min-w-0 text-[12px] leading-[16px]" style={{ opacity: 0.7 }}>
          <div className="truncate">{createdLabel}</div>
          {modifiedLabel && <div className="truncate">{modifiedLabel}</div>}
        </div>
      </div>
    </div>
  );
}

// Right-click menu for the board. Renders the item menu when an item was
// clicked, otherwise the canvas menu (whose "New X" entries come from the
// tool registry).
export default function BoardContextMenu({
  contextMenu,
  contextItem,
  boardBackgroundColor,
  gridStyle,
  userSettings,
  onClose,
  onUndo,
  canUndo,
  onUpdateItemData,
  onSendToFront,
  onSendToBack,
  onDuplicate,
  onDelete,
  onSelectAll,
  onCreateItem,
  onSetBoardBackground,
  onToggleDotGrid,
  onOpenInNewTab,
  onCopy,
  onCut,
  onRename,
  onToggleLock,
  onGroupIntoColumn,
  onCreateShortcut
}) {
  const isBoardItemMenu = contextMenu.itemId && (contextItem?.type === 'board' || contextItem?.type === 'shortcut');
  const isNestedMenu = Boolean(contextMenu.columnId);
  const menuWidth = isNestedMenu ? 180 : (isBoardItemMenu ? 256 : (contextMenu.itemId ? 260 : 239));
  const menuHeight = isNestedMenu ? 40 : (isBoardItemMenu ? 480 : (contextMenu.itemId ? 260 : 330));

  return (
    <>
      <div className="fixed inset-0 z-40" onPointerDown={onClose} onContextMenu={(e) => { e.preventDefault(); onClose(); }} />
      <div
        className={isNestedMenu ? 'fixed z-50 text-white' : (contextMenu.itemId && !isBoardItemMenu ? 'fixed z-50 bg-menu border border-menu-border rounded-lg shadow-xl py-1 min-w-[160px] text-sm text-menu-text' : 'fixed z-50 text-white')}
        style={{
          left: Math.min(contextMenu.x, window.innerWidth - menuWidth - 8),
          top: Math.min(contextMenu.y, window.innerHeight - menuHeight - 8)
        }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {contextMenu.columnId ? (
          <div className="w-[180px] rounded-[2px] py-[5px] text-[14px]" style={{ backgroundColor: 'var(--mila-ctx-bg)', borderColor: 'var(--mila-ctx-border)', borderWidth: 1, borderStyle: 'solid', color: 'var(--mila-ctx-text)', boxShadow: '0 12px 28px rgba(0,0,0,0.45)' }}>
            <button className="flex h-[28px] w-full items-center px-[16px] text-left text-red-600 dark:text-red-400" {...ctxRowHover} onClick={onDelete}>
              <Trash2 size={15} className="mr-2" /> Delete
            </button>
          </div>
        ) : isBoardItemMenu ? (
          <BoardNodeMenu
            contextItem={contextItem}
            userSettings={userSettings}
            onUpdateItemData={onUpdateItemData}
            onOpenInNewTab={onOpenInNewTab}
            onCut={onCut}
            onCopy={onCopy}
            onDuplicate={onDuplicate}
            onDelete={onDelete}
            onRename={onRename}
            onGroupIntoColumn={onGroupIntoColumn}
            onToggleLock={onToggleLock}
            onSendToFront={onSendToFront}
            onSendToBack={onSendToBack}
            onCreateShortcut={onCreateShortcut}
          />
        ) : contextMenu.itemId ? (
          <>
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
            <button disabled={!canUndo} className="flex h-[26px] w-full items-center justify-between px-[16px] text-left transition-colors disabled:opacity-40" {...ctxRowHover} onClick={onUndo}>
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
                onClick={() => onCreateItem(entry.type, entry.dataOverrides)}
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
