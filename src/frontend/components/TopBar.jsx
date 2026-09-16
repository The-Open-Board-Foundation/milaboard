import React from 'react';
import {
  Bell, HelpCircle, Home, RefreshCw, RotateCcw, RotateCw,
  Search, Settings, Smartphone
} from 'lucide-react';
import { DEFAULT_BOARD_COLOR } from '../lib/colors.js';
import { getBoardIcon } from '../lib/boardOptions.js';

export default function TopBar({
  breadcrumbs,
  saveStatus,
  onOpenBoard,
  isAccountMenuOpen,
  onToggleAccountMenu,
  showUndoRedo,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  conflictMessage,
  onExportRecovery,
  onDiscardAndReload,
  onRefresh,
  refreshBusy,
  refreshMessage,
  onOpenSearch,
  onShare,
  onOpenShared
}) {
  return (
    <div className="relative h-[35px] flex items-center justify-between px-[14px] z-10 select-none w-full" style={{ backgroundColor: 'var(--mila-topbar-bg)', color: 'var(--mila-topbar-text)', boxShadow: '0 1px 0 var(--mila-topbar-shadow)' }}>
      <button
        className="flex h-8 items-center gap-2 rounded px-1.5 text-[13px] font-semibold hover:opacity-100 opacity-70"
        style={{ color: 'var(--mila-topbar-text)' }}
        onClick={() => onOpenBoard('home')}
        title="Home"
      >
        <span className="flex h-[18px] w-[18px] items-center justify-center rounded-full" style={{ backgroundColor: 'var(--mila-topbar-home-bg)', color: 'var(--mila-topbar-home-text)' }}>
          <Home size={11} fill="currentColor" />
        </span>
        <span>Home</span>
      </button>

      <div className="absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center gap-2 min-w-0 max-w-[45vw] overflow-hidden">
        {breadcrumbs.map((crumb, index) => {
          const Icon = getBoardIcon(crumb.id === 'home' ? 'home' : crumb.icon);
          return (
            <React.Fragment key={crumb.id}>
              {index > 0 && <span className="text-sm shrink-0" style={{ opacity: 0.25, color: 'var(--mila-topbar-crumb)' }}>/</span>}
              <button
                className="flex items-center gap-2 h-8 px-1.5 rounded hover:opacity-80 text-sm font-semibold min-w-0"
                style={{ color: 'var(--mila-topbar-crumb)' }}
                onClick={() => onOpenBoard(crumb.id)}
                title={crumb.title}
              >
                <span
                  className={`w-5 h-5 rounded flex items-center justify-center shrink-0 ${crumb.id === 'home' ? 'bg-[#e5e5e5] text-[#303030]' : 'text-black/70'}`}
                  style={crumb.id === 'home' ? undefined : { backgroundColor: crumb.color || DEFAULT_BOARD_COLOR }}
                >
                  <Icon size={13} fill="currentColor" />
                </span>
                <span className="truncate max-w-[11rem]">{crumb.title}</span>
              </button>
            </React.Fragment>
          );
        })}
      </div>

      <div className="flex items-center gap-2 shrink-0" style={{ color: 'var(--mila-topbar-icon)' }}>
        {onOpenShared && <button onClick={onOpenShared} className="rounded px-2 py-1 text-xs hover:bg-white/10" title="Shared with me">Shared</button>}
        {onShare && <button onClick={onShare} className="rounded px-2 py-1 text-xs hover:bg-white/10" title="Share this board">Share</button>}
        {saveStatus !== 'saved' && (
          <span
            className={`text-[11px] font-medium ${saveStatus === 'error' || saveStatus === 'conflict' ? 'text-red-400' : 'opacity-60'}`}
            role="status"
            title={saveStatus === 'conflict' ? 'Download your unsaved work, then discard it and reload the saved board.' : saveStatus === 'error' ? 'Changes could not be saved. Milaboard will retry automatically.' : 'Saving changes'}
          >
            {saveStatus === 'conflict' ? 'Unsaved changes — conflict' : saveStatus === 'error' ? 'Save failed — retrying' : 'Saving…'}
          </span>
        )}
        {conflictMessage && <span className="max-w-[20rem] break-words text-[11px] text-red-400" role="status" title={conflictMessage}>Conflict: {conflictMessage}</span>}
        {conflictMessage && <button onClick={onExportRecovery} className="rounded px-1 text-[11px] text-red-300 hover:bg-white/10">Download unsaved work</button>}
        {conflictMessage && <button onClick={onDiscardAndReload} className="rounded px-1 text-[11px] text-red-300 hover:bg-white/10">Discard unsaved work and reload</button>}
        {onRefresh && <button onClick={onRefresh} disabled={refreshBusy} className="rounded p-0.5 enabled:hover:bg-white/10 disabled:opacity-30" title="Refresh saved board" aria-label="Refresh saved board"><RefreshCw size={17} className={refreshBusy ? 'animate-spin' : ''} /></button>}
        {refreshMessage && <span className="text-[11px] text-red-400" role="status">{refreshMessage}</span>}
        {showUndoRedo && (
          <>
            <button onClick={onUndo} disabled={!canUndo} className="rounded p-0.5 enabled:hover:bg-white/10 disabled:opacity-30" title="Undo (Ctrl/Cmd+Z)" aria-label="Undo">
              <RotateCcw size={17} />
            </button>
            <button onClick={onRedo} disabled={!canRedo} className="rounded p-0.5 enabled:hover:bg-white/10 disabled:opacity-30" title="Redo (Ctrl/Cmd+Shift+Z or Ctrl+Y)" aria-label="Redo">
              <RotateCw size={17} />
            </button>
            <span className="h-5 w-px" style={{ backgroundColor: 'var(--mila-topbar-divider)' }} />
          </>
        )}
        <Smartphone size={17} className="opacity-70" />
        <HelpCircle size={17} className="opacity-70" />
        <button onClick={onOpenSearch} className="rounded p-0.5 opacity-70 hover:bg-white/10 hover:opacity-100" title="Search this board (Ctrl/Cmd+K)" aria-label="Search this board">
          <Search size={18} />
        </button>
        <Bell size={17} className="opacity-70" />
        <button
          onClick={onToggleAccountMenu}
          className={`w-7 h-7 rounded flex items-center justify-center hover:bg-white/10 transition-all duration-200 active:scale-95 ${isAccountMenuOpen ? 'text-white bg-white/10' : 'text-[#858585] hover:text-white'}`}
          title="Settings & Profile"
        >
          <Settings size={18} />
        </button>
      </div>
    </div>
  );
}
