import { Trash2 } from 'lucide-react';
import { moreToolbarItems, sidebarToolbarItems } from '../tools/registry.jsx';

export default function Sidebar({
  onToolDragStart,
  onStartDrawing,
  isMoreToolbarOpen,
  onToggleMoreToolbar,
  onCloseMoreToolbar,
  selectedCount,
  isDraggingOverTrash,
  onTrashClick,
  onPointerDown,
  disabled = false
}) {
  const handleItemClick = (item) => {
    if (item.action === 'draw') onStartDrawing();
    if (item.action === 'more') onToggleMoreToolbar();
  };

  return (
    <div
      className="z-20 select-none overflow-visible flex flex-col w-[64px] shrink-0"
      style={{ backgroundColor: 'var(--mila-sidebar-bg)', boxShadow: 'inset -1px 0 0 var(--mila-sidebar-border)' }}
      onPointerDown={onPointerDown}
    >
      <div className="flex h-full w-[64px] flex-col items-center justify-between overflow-visible pt-[19px] pb-[12px]">
        <div className="flex w-full flex-col items-center gap-[11px]">
          {sidebarToolbarItems.map((item, index) => {
            if (item.type === 'divider') {
              return <div key={`divider-${index}`} className="my-[2px] h-px w-[32px]" style={{ backgroundColor: 'var(--mila-sidebar-divider)' }} />;
            }

            const Icon = item.icon;
            const isDraggable = item.draggable && !disabled;
            const hasAccent = Boolean(item.accent);
            const iconTileClass = item.bareIcon
              ? 'bg-transparent group-hover/tool:opacity-100 opacity-60'
              : hasAccent
                ? `${item.accent}`
                : '';
            const iconTileStyle = (!item.bareIcon && !hasAccent)
              ? { backgroundColor: 'var(--mila-sidebar-icon-bg)', color: 'var(--mila-sidebar-icon-text)' }
              : {};

            return (
              <div
                key={item.type}
                draggable={isDraggable}
                onDragStart={(e) => isDraggable && onToolDragStart(e, item.type)}
                onClick={() => !disabled && handleItemClick(item)}
                className={`group/tool relative flex w-full flex-col items-center gap-[4px] text-center ${isDraggable ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'}`}
                title={isDraggable ? `Drag to add ${item.label}` : item.label}
              >
                <div className={`flex h-[32px] w-[32px] items-center justify-center rounded-[3px] transition-colors ${item.type === 'more' && isMoreToolbarOpen ? 'bg-[#6b6b6b] text-white' : iconTileClass}`} style={item.type === 'more' && isMoreToolbarOpen ? {} : iconTileStyle}>
                  <Icon size={item.bareIcon ? 29 : 21} strokeWidth={item.bareIcon ? 1.5 : 2} />
                </div>
                {item.label && (
                  <span className="block max-w-[58px] truncate text-[11px] leading-[12px]" style={{ color: 'var(--mila-sidebar-label)' }}>
                    {item.label}
                  </span>
                )}
                {item.type === 'more' && isMoreToolbarOpen && (
                  <>
                    <span className="absolute left-full top-1/2 z-30 h-0 w-0 -translate-y-1/2 border-y-[8px] border-l-[8px] border-y-transparent" style={{ borderLeftColor: 'var(--mila-more-bg)' }} />
                    <div className="absolute left-[calc(100%+8px)] top-[-88px] z-30 w-[218px] rounded-[4px] p-[22px]" style={{ backgroundColor: 'var(--mila-more-bg)', boxShadow: '0 14px 32px var(--mila-more-shadow)' }}>
                      <div className="grid grid-cols-3 gap-x-[23px] gap-y-[20px]">
                        {moreToolbarItems.map((moreItem) => {
                          const MoreIcon = moreItem.icon;
                          return (
                            <button
                              key={moreItem.type}
                              className="flex w-[42px] flex-col items-center gap-[7px] text-center"
                              onClick={(event) => {
                                event.stopPropagation();
                                if (moreItem.action === 'draw') onStartDrawing();
                                onCloseMoreToolbar();
                              }}
                              title={moreItem.label}
                            >
                              <span className={`flex h-[35px] w-[35px] items-center justify-center rounded-[2px] ${moreItem.tileClass || ''}`} style={moreItem.tileClass ? {} : { backgroundColor: 'var(--mila-more-tile-bg)' }}>
                                <MoreIcon size={23} strokeWidth={moreItem.type === 'heading' ? 2.6 : 2} className={moreItem.iconClass} />
                              </span>
                              <span className="text-[12px] leading-[13px]" style={{ color: 'var(--mila-more-tile-label)' }}>
                                {moreItem.label}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex w-full flex-col items-center">
          <div
            id="sidebar-trash"
            className="group/tool flex w-full shrink-0 flex-col items-center gap-[4px]"
            onClick={disabled ? undefined : onTrashClick}
            title={selectedCount > 0 ? 'Delete selected items' : 'Drag items here to delete'}
          >
            <div className={`flex h-[34px] w-[34px] items-center justify-center transition-all duration-300 ${
              isDraggingOverTrash
                ? 'text-red-400 scale-105'
                : selectedCount > 0
                  ? 'group-hover/tool:text-red-400 cursor-pointer'
                  : 'cursor-default'
            }`} style={isDraggingOverTrash ? {} : selectedCount > 0 ? { color: 'var(--mila-sidebar-trash)' } : { color: 'var(--mila-sidebar-trash-disabled)' }}>
              <Trash2
                size={30}
                fill="currentColor"
                strokeWidth={1.2}
                className={`transition-all duration-300 ${isDraggingOverTrash ? 'animate-bounce text-red-500' : ''}`}
              />
            </div>
            <span className={`text-[11px] leading-[12px] select-none ${
              isDraggingOverTrash
                ? 'text-red-500'
                : selectedCount > 0 ? 'text-red-400' : ''
            }`} style={isDraggingOverTrash || selectedCount > 0 ? {} : { color: 'var(--mila-sidebar-label)' }}>
              {isDraggingOverTrash ? 'Delete' : 'Trash'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
