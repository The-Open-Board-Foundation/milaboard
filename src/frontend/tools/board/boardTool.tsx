import { ArrowUpRight, LayoutTemplate } from 'lucide-react';

import { createBoardData, DEFAULT_BOARD_COLOR, DEFAULT_BOARD_ICON, DEFAULT_BOARD_TITLE, getBoardTitle } from '../../../shared/domain/containerContent';
import { getDefaultItemDimensions, getItemDimensions } from '../../../shared/domain/itemGeometry';
import { getBoardIcon } from '../../lib/boardOptions';
import { getAvailableBoardReferenceId } from '../../lib/boardReferences';
import { EMPTY_CONTENT_COUNTS, formatContentCounts } from '../../../shared/domain/contentCounts';
import ItemTitleEditor from '../../features/items/ItemTitleEditor';

import { BoardTool } from '../BoardTool';
import { LinkButton } from '../shared';
import { ICON_SIZE } from '../../lib/uiScale';

// Concrete Implementation: A Nested Board Node
export class BoardNodeTool extends BoardTool {
  constructor() {
    super('board', 'Board', <LayoutTemplate size={ICON_SIZE.xl} />);
  }

  getInitialData() {
    return createBoardData();
  }

  onDoubleClick(item: any, ctx: any) {
    ctx.openBoard(item.id);
  }

  render(item: any, ctx: any) {
    const { isSelected, isEditing, setEditing, updateItemData, onLinkStart, readOnly } = ctx;
    const isColumnCard = Boolean(ctx.isColumnCard);
    const dimensions = getItemDimensions(item);
    const childCount = ctx.childCount ?? EMPTY_CONTENT_COUNTS;
    const hideUnknownPreviewCount = ctx.isPreview && ctx.childCount == null;
    const Icon = getBoardIcon(item.data.icon || DEFAULT_BOARD_ICON);

    return (
      <div
        className={`flex select-none ${isColumnCard ? 'mila-board-node-column-card box-border w-full min-w-0 flex-row items-stretch' : 'flex-col items-center'}`}
        style={isColumnCard
          ? undefined
          : { width: dimensions.width, padding: '9px 10px 10px' }}
      >
        <div
          className={`mila-board-node-icon relative flex shrink-0 items-center justify-center rounded-board transition-[box-shadow,filter,transform] duration-normal ${ctx.isDropTarget ? 'mila-board-node-icon-can-drop' : ''} ${isSelected ? 'shadow-[0_0_0_2px_var(--mila-white),0_3px_10px_color-mix(in_srgb,var(--mila-black)_22%,transparent)]' : 'shadow-sm'}`}
          style={{
            width: isColumnCard ? 60 : 72,
            height: isColumnCard ? 60 : 72,
            backgroundColor: item.data.color || DEFAULT_BOARD_COLOR
          }}
        >
          {(item.type !== 'board' || Boolean(item.data.label?.trim())) && <div className="mila-board-node-symbol flex h-9 w-9 items-center justify-center rounded-ui-md bg-white/15 text-white/90">
            <Icon size={22} fill="currentColor" className="text-white/90" style={{ color: /^#[0-9a-f]{6}$/i.test(item.data.secondaryColor || '') ? item.data.secondaryColor : undefined }} />
          </div>}

          {this.renderBadge(item, ctx)}

          {isSelected && onLinkStart && !readOnly && (
            <LinkButton onPointerDown={onLinkStart} item={item} />
          )}
        </div>
        <div
          className={`flex min-w-0 flex-col ${isColumnCard ? 'mila-board-node-column-details flex-1 items-start justify-center' : 'mila-board-node-canvas-details items-center'}`}
          style={isColumnCard ? { marginLeft: 10 } : { width: 180, marginTop: 6 }}
        >
          {isEditing && !readOnly ? (
            <ItemTitleEditor
              value={item.data.label}
              defaultTitle={DEFAULT_BOARD_TITLE}
              ariaLabel="Board title"
              addAnotherType="board"
              itemId={item.id}
              containerId={ctx.columnId}
              multiline
              className={`min-w-0 select-text whitespace-pre-wrap border-b border-white/40 bg-transparent text-ui-lg font-semibold leading-5 outline-none ${isColumnCard ? 'mila-board-node-column-title-input text-left' : 'mila-board-node-canvas-title-input text-center'}`}
              style={{ color: 'var(--mila-board-node-label)', wordBreak: 'break-word' }}
              onCommit={label => updateItemData(item.id, (data: any) => ({ ...data, label }))}
              onFinish={() => setEditing(false)}
            />
          ) : (
            <h3 className={`min-w-0 whitespace-pre-wrap text-ui-lg font-semibold leading-5 ${isColumnCard ? 'mila-board-node-column-title text-left' : 'mila-board-node-canvas-title text-center'}`} style={{ color: 'var(--mila-board-node-label)', wordBreak: 'break-word' }} onPointerDown={event => {
              if (!isSelected || readOnly || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
              event.stopPropagation();
              setEditing(true);
            }}>{getBoardTitle(item.data.label)}</h3>
          )}
          {!hideUnknownPreviewCount && <p className={`${isColumnCard ? 'mila-board-node-column-count text-left' : 'mila-board-node-canvas-count text-center'} whitespace-nowrap text-xs leading-[12px]`} style={{ color: 'var(--mila-board-node-count)' }}>{ctx.referenceUnavailable ? 'Board unavailable' : formatContentCounts(childCount)}</p>}
        </div>
      </div>
    );
  }
}

// Concrete Implementation: A Shortcut (alias pointing at another board)
// Reuses BoardNodeTool's render almost verbatim (same tile/label/count
// layout), but the child count is resolved from the *target* board and a
// small arrow badge marks the tile as a shortcut.
export class ShortcutTool extends BoardNodeTool {
  constructor() {
    // Skip BoardNodeTool's constructor's own super() chain by calling BoardTool directly.
    super();
    this.type = 'shortcut';
    this.name = 'Shortcut';
  }

  getInitialData() {
    return { ...createBoardData(), targetBoardId: null, ...getDefaultItemDimensions(this.type) };
  }

  onDoubleClick(item: any, ctx: any) {
    const targetId = getAvailableBoardReferenceId(item, ctx.childCounts);
    if (targetId) ctx.openBoard(targetId);
  }

  // Overrides the childCount source (target board's count, not our own id)
  // before delegating to BoardNodeTool's render for the shared markup.
  render(item: any, ctx: any) {
    const childCount = ctx.isPreview ? ctx.childCounts?.[item.data.targetBoardId] ?? null
      : ctx.childCounts?.[item.data.targetBoardId] || EMPTY_CONTENT_COUNTS;
    return super.render(item, { ...ctx, childCount, referenceUnavailable: !ctx.isPreview && !getAvailableBoardReferenceId(item, ctx.childCounts) });
  }

  // Small circular arrow badge, bottom-left of the 58px tile (like an OS
  // shortcut overlay), marking this node as an alias rather than the board.
  renderBadge() {
    return (
      <div
        className="absolute -bottom-1 -left-1 w-5 h-5 rounded-full flex items-center justify-center shadow-sm"
        style={{ backgroundColor: 'color-mix(in srgb, var(--mila-black) 55%, transparent)' }}
      >
        <ArrowUpRight size={ICON_SIZE.sm} strokeWidth={2.5} className="text-white/90" />
      </div>
    );
  }
}
