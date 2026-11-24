import { cardCapabilities } from '../cardCapabilities';
import { ArrowLeft, ArrowUpRight, ChevronRight, ImagePlus, LayoutTemplate, MoreHorizontal, Palette, Pencil, Trash2 } from 'lucide-react';
import { createElement, useEffect, useMemo, useRef, useState, type ChangeEvent, type MouseEvent, type MouseEventHandler, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { BOARD_PICKER_COLORS, createBoardData, DEFAULT_BOARD_COLOR, DEFAULT_BOARD_ICON, DEFAULT_BOARD_TITLE, getBoardTitle, resolveBoardCoverImageUrl } from '../../../shared/domain/containerContent';
import { createId } from '../../../shared/id';
import { uploadAttachment } from '../../features/files/attachmentTransport';
import { generateDualColorList } from '../../../shared/domain/boardAutoColor';
import { getDefaultBoardColorPalette, isValidBoardColorPalette } from '../../../shared/domain/boardDefaultColorPalette';
import { getDefaultItemDimensions, getItemDimensions } from '../../../shared/domain/itemGeometry';
import { boardColorOptions, boardIconOptions, getBoardIcon } from '../../lib/boardOptions';
import { FALLBACK_PICKER_HEX } from '../../lib/colors';
import { useAnchoredPopupPosition } from '../../hooks/useAnchoredPopupPosition';
import ContextMenuSurface from '../../components/ContextMenuSurface';
import { ContextMenuDivider, ContextMenuRow } from '../../components/ContextMenuPrimitives';
import { ClipboardActionRows, FlatLayerActionRows, ItemMetadataFooter, LockActionRow, RenameActionRow } from '../../components/ContextMenuActionRows';
import BoardReferenceMenuRows from '../../components/BoardReferenceMenuRows';
import ContextMenuDisclosure from '../../components/ContextMenuDisclosure';
import { getAvailableBoardReferenceId } from '../../lib/boardReferences';
import { EMPTY_CONTENT_COUNTS, formatContentCounts } from '../../../shared/domain/contentCounts';
import ItemTitleEditor from '../../features/items/ItemTitleEditor';

import { BoardTool } from '../BoardTool';
import { LinkButton } from '../shared';
import { ICON_SIZE } from '../../lib/uiScale';
import { BoardToolbarIcon } from '../toolbarIcons';
import UnsortedBoardCard from '../../components/UnsortedBoardCard';
import type { CardProps, ItemMenuProps, CardDefinition, CardMenuDefinition, CardSidebarDefinition, ToolContext, ToolItem, ItemData } from '../cardConfiguration';

export const boardToolbar = { type: 'board', label: 'Board', icon: BoardToolbarIcon, draggable: true, editOnCreate: true, accent: 'bg-tool-blue text-white' } as const;
export const boardMenu: CardMenuDefinition = { boardReference: true, template: true };
export const shortcutMenu: CardMenuDefinition = { boardReference: true };
export const boardSidebar: CardSidebarDefinition = { selected: slots => slots.extra, editing: slots => slots.extra };

// Concrete Implementation: A Nested Board Node
export class BoardNodeTool extends BoardTool {
  constructor() {
    super('board', 'Board', <LayoutTemplate size={ICON_SIZE.xl} />);
  }

  getInitialData() {
    return createBoardData();
  }

  onDoubleClick(item: ToolItem, ctx: ToolContext) {
    ctx.openBoard?.(item.id);
  }

}

export function BoardNodeCard({ item, ctx, badge = null }: CardProps & { badge?: ReactNode }) {
  const { isSelected, isEditing, setEditing, updateItemData, onLinkStart, readOnly } = ctx;
  const isColumnCard = Boolean(ctx.isColumnCard);
  const dimensions = getItemDimensions(item);
  const childCount = ctx.childCount ?? EMPTY_CONTENT_COUNTS;
  const hideUnknownPreviewCount = ctx.isPreview && ctx.childCount == null;
  const Icon = getBoardIcon(item.data.icon || DEFAULT_BOARD_ICON);
  const coverUrl = resolveBoardCoverImageUrl(item.data, ctx.attachmentBasePath);
  const [failedCoverUrl, setFailedCoverUrl] = useState<string | null>(null);
  const showCover = Boolean(coverUrl && failedCoverUrl !== coverUrl);

  return (
    <div
      className={`flex select-none ${isColumnCard ? 'mila-board-node-column-card box-border w-full min-w-0 flex-row items-stretch' : 'flex-col items-center'}`}
      style={isColumnCard
        ? undefined
        : { width: dimensions.width, padding: '9px 10px 10px' }}
    >
      <div
        className={`mila-board-node-icon relative flex shrink-0 items-center justify-center rounded-board transition-[box-shadow,filter,transform] duration-normal ${ctx.isDropTarget ? 'mila-board-node-icon-can-drop' : ''} ${isSelected ? 'mila-card-selected' : 'shadow-sm'}`}
        style={{
          width: isColumnCard ? 60 : 72,
          height: isColumnCard ? 60 : 72,
          backgroundColor: item.data.color || DEFAULT_BOARD_COLOR
        }}
      >
        {showCover ? (
          <img
            src={coverUrl!}
            alt=""
            draggable={false}
            referrerPolicy="no-referrer"
            className="h-full w-full rounded-board object-cover"
            onError={() => setFailedCoverUrl(coverUrl)}
          />
        ) : (item.type !== 'board' || Boolean(item.data.label?.trim())) && <div className="mila-board-node-symbol flex h-9 w-9 items-center justify-center rounded-ui-md bg-white/15 text-white/90">
          {createElement(Icon, { size: 22, fill: 'currentColor', className: 'text-white/90', style: { color: /^#[0-9a-f]{6}$/i.test(item.data.secondaryColor || '') ? item.data.secondaryColor : undefined } })}
        </div>}

        {badge}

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
            containerId={ctx.columnId ?? undefined}
            multiline
            autoGrowBox
            className={`min-w-0 select-text whitespace-pre-wrap text-ui-lg font-semibold leading-5 ${isColumnCard ? 'mila-board-node-column-title-input text-left' : 'mila-board-node-canvas-title-input text-center'}`}
            style={{ color: 'var(--mila-board-node-label)', wordBreak: 'break-word' }}
            onCommit={label => updateItemData?.(item.id, (data: ItemData) => ({ ...data, label }))}
            onFinish={() => setEditing?.(false)}
          />
        ) : (
          <h3
            className={`min-w-0 whitespace-pre-wrap text-ui-lg font-semibold leading-5 ${isColumnCard ? 'mila-board-node-column-title text-left' : 'mila-board-node-canvas-title text-center'}`}
            style={{ color: 'var(--mila-board-node-label)', wordBreak: 'break-word' }}
            onPointerDown={event => {
              if (!isSelected || readOnly || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              event.stopPropagation();
              setEditing?.(true);
            }}
            onClick={event => {
              if (!isSelected || readOnly) return;
              event.stopPropagation();
            }}
            onDoubleClick={event => {
              if (!isSelected || readOnly) return;
              event.stopPropagation();
            }}
          >{getBoardTitle(item.data.label)}</h3>
        )}
        {!hideUnknownPreviewCount && (
          !ctx.referenceUnavailable && Boolean((childCount as { isTemplate?: boolean })?.isTemplate) ? (
            <span
              className={`mt-1 inline-block rounded px-1.5 py-0.5 text-ui-2xs font-semibold uppercase tracking-wider leading-none ${isColumnCard ? 'self-start' : ''}`}
              style={{
                backgroundColor: 'color-mix(in srgb, var(--mila-board-node-count) 18%, transparent)',
                color: 'var(--mila-board-node-count)'
              }}
            >Template</span>
          ) : (
            <p className={`${isColumnCard ? 'mila-board-node-column-count text-left' : 'mila-board-node-canvas-count text-center'} whitespace-nowrap text-xs leading-[12px]`} style={{ color: 'var(--mila-board-node-count)' }}>{ctx.referenceUnavailable ? 'Board unavailable' : formatContentCounts(childCount)}</p>
          )
        )}
      </div>
    </div>
  );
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

  onDoubleClick(item: ToolItem, ctx: ToolContext) {
    const targetId = getAvailableBoardReferenceId(item, ctx.childCounts);
    if (targetId) ctx.openBoard?.(targetId);
  }

  // Overrides the childCount source (target board's count, not our own id)
  // before delegating to BoardNodeTool's render for the shared markup.


  // Small circular arrow badge, bottom-left of the 58px tile (like an OS
  // shortcut overlay), marking this node as an alias rather than the board.

}

// Small circular arrow badge, bottom-left of the tile, marks a shortcut.
const ShortcutBadge = () => (
  <div
    className="absolute -bottom-1 -left-1 w-5 h-5 rounded-full flex items-center justify-center shadow-sm"
    style={{ backgroundColor: 'color-mix(in srgb, var(--mila-black) 55%, transparent)' }}
  >
    <ArrowUpRight size={ICON_SIZE.sm} strokeWidth={2.5} className="text-white/90" />
  </div>
);

// Same tile as a board. The child count comes from the target board.
export function ShortcutCard({ item, ctx }: CardProps) {
  const childCount = ctx.isPreview ? ctx.childCounts?.[item.data.targetBoardId] ?? null
    : ctx.childCounts?.[item.data.targetBoardId] || EMPTY_CONTENT_COUNTS;
  return <BoardNodeCard item={item} ctx={{ ...ctx, childCount, referenceUnavailable: !ctx.isPreview && !getAvailableBoardReferenceId(item, ctx.childCounts) }} badge={<ShortcutBadge />} />;
}


export function BoardToolbar({ board, attachmentBasePath = '', suggestedColors, onChange, onRename, onMore, onBack }: { board: ToolItem; attachmentBasePath?: string; suggestedColors?: string[] | null; onChange: (patch: ItemData) => void; onRename: () => void; onMore: MouseEventHandler<HTMLElement>; onBack: () => void }) {
  const [picker, setPicker] = useState<'color' | 'icon' | null>(null);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [coverUploadError, setCoverUploadError] = useState('');
  const anchorRef = useRef<HTMLElement | null>(null);
  const popupRef = useRef<HTMLDivElement | null>(null);
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const palette = useMemo(() => isValidBoardColorPalette(suggestedColors) ? suggestedColors : getDefaultBoardColorPalette(null), [suggestedColors]);
  const pairs = useMemo(() => generateDualColorList(palette).slice(0, 7), [palette]);
  useAnchoredPopupPosition(Boolean(picker), anchorRef, popupRef);
  useEffect(() => () => { uploadAbortRef.current?.abort(); }, []);
  useEffect(() => {
    if (!picker) return;
    const close = (event: PointerEvent) => {
      if (!popupRef.current?.contains(event.target as Node) && !anchorRef.current?.contains(event.target as Node)) setPicker(null);
    };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') setPicker(null); };
    document.addEventListener('pointerdown', close, true);
    document.addEventListener('keydown', key, true);
    return () => { document.removeEventListener('pointerdown', close, true); document.removeEventListener('keydown', key, true); };
  }, [picker]);
  const Icon = getBoardIcon(board.data.icon);
  const coverUrl = resolveBoardCoverImageUrl(board.data, attachmentBasePath);
  const buttonClass = 'mila-link-toolbar-control flex w-full flex-col items-center text-center focus-visible:outline focus-visible:outline-2';
  const tileClass = 'mila-link-toolbar-control-icon mila-toolbar-icon flex items-center justify-center';
  const toggle = (kind: 'color' | 'icon', event: MouseEvent<HTMLElement>) => { anchorRef.current = event.currentTarget; setCoverUploadError(''); setPicker(picker === kind ? null : kind); };
  const setColor = (color: string, secondaryColor: string | null = null) => onChange({ color, secondaryColor, autoColorIndex: null });
  const handleCoverFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file || !attachmentBasePath) return;
    if (!file.type.startsWith('image/')) {
      setCoverUploadError('Please choose an image file.');
      return;
    }
    uploadAbortRef.current?.abort();
    const controller = new AbortController();
    uploadAbortRef.current = controller;
    setUploadingCover(true);
    setCoverUploadError('');
    try {
      const attachment = await uploadAttachment(attachmentBasePath, file, `cover_${createId()}`, undefined, controller.signal);
      if (controller.signal.aborted) return;
      onChange({ coverAttachmentId: attachment.id, coverImage: null });
      setPicker(null);
    } catch (caught: any) {
      if (controller.signal.aborted || caught?.name === 'AbortError') return;
      setCoverUploadError(caught?.message || 'Cover image upload failed.');
    } finally {
      if (uploadAbortRef.current === controller) {
        uploadAbortRef.current = null;
        setUploadingCover(false);
      }
    }
  };
  const swatch = (color: string, secondary: string | null = null) => <button key={`${color}-${secondary || ''}`} type="button" aria-label={secondary ? `Set board colors ${color} and ${secondary}` : `Set board color ${color}`} aria-pressed={board.data.color?.toLowerCase() === color.toLowerCase() && (board.data.secondaryColor || null)?.toLowerCase() === secondary?.toLowerCase()} className="h-5 w-6 rounded-ui-xs focus-visible:outline focus-visible:outline-2 aria-pressed:ring-2 aria-pressed:ring-offset-2" style={{ background: secondary ? `linear-gradient(45deg, ${color} 50%, ${secondary} 50%)` : color }} onClick={() => { setColor(color, secondary); setPicker(null); }} />;
  return <div className="flex w-full flex-col items-center gap-1.25">
    <button type="button" aria-label="Back to tools" className="w-full py-2 text-ui-sm" onClick={onBack}><ArrowLeft size={ICON_SIZE.sm} className="mx-auto" /></button>
    <button type="button" className={buttonClass} aria-label="Board color" aria-expanded={picker === 'color'} onClick={event => toggle('color', event)}>
      <span className={tileClass}><span className="h-5 w-5 rounded-ui-xs" style={{ backgroundColor: board.data.color || DEFAULT_BOARD_COLOR }} /></span><span className="mila-toolbar-label">Color</span>
    </button>
    <button type="button" className={buttonClass} aria-label="Board icon" aria-expanded={picker === 'icon'} onClick={event => toggle('icon', event)}>
      <span className={tileClass}>
        {coverUrl
            ? <img src={coverUrl} alt="" referrerPolicy="no-referrer" className="h-5 w-5 rounded-ui-xs object-cover" />
            : (board.data.label?.trim() && createElement(Icon, { size: ICON_SIZE.md, fill: 'currentColor', style: { color: /^[\da-f]{6}$/i.test(board.data.secondaryColor || '') ? board.data.secondaryColor : undefined } }))}
      </span><span className="mila-toolbar-label">Icon</span>
    </button>
    <button type="button" className={buttonClass} onClick={onRename}>
      <span className={tileClass}><Pencil size={ICON_SIZE.md} /></span><span className="mila-toolbar-label">Rename</span>
    </button>
    <button type="button" aria-label="More board actions" className="mila-toolbar-more-trigger-icon flex items-center justify-center rounded-ui-sm bg-n-600 text-white" onClick={onMore}><MoreHorizontal size={ICON_SIZE.md} /></button>
    {picker && createPortal(<ContextMenuSurface ref={popupRef} role="dialog" aria-label={picker === 'color' ? 'Board colors' : 'Board icons'} className="fixed z-sidebar-popup-top w-50 p-4" style={{ top: 8, left: 72 }}>
      {picker === 'color' ? <>
        <div className="grid grid-cols-5 gap-2" aria-label="Basic colors">{BOARD_PICKER_COLORS.map(color => swatch(color))}</div>
        <div className="my-4 h-px bg-edge" />
        <div className="grid grid-cols-5 gap-2" aria-label="Two-color combinations">{pairs.map(pair => swatch(pair.primary, pair.secondary))}</div>
        <div className="my-4 h-px bg-edge" />
        <div className="grid grid-cols-5 gap-2" aria-label="Suggested colors">{palette?.map((color: string) => swatch(color))}</div>
        <label className="relative mt-4 flex h-8 cursor-pointer items-center justify-center gap-2 rounded-ui-sm border border-edge text-ui-xs hover:bg-black/10 focus-within:outline focus-within:outline-2"><Palette size={ICON_SIZE.md} />Custom color…<input type="color" aria-label="Custom board color" value={/^#[\da-f]{6}$/i.test(board.data.color || '') ? board.data.color : FALLBACK_PICKER_HEX} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" onChange={event => setColor(event.currentTarget.value)} /></label>
      </> : <>
        <div className="grid grid-cols-4 gap-2">{boardIconOptions.map(option => <button key={option.value} type="button" aria-label={`Set board icon ${option.label}`} aria-pressed={!coverUrl && board.data.icon === option.value} className="flex h-8 w-8 items-center justify-center rounded hover:bg-black/10 focus-visible:outline focus-visible:outline-2" onClick={() => { onChange({ icon: option.value, coverAttachmentId: null, coverImage: null }); setPicker(null); }}>{createElement(option.icon, { size: ICON_SIZE.md })}</button>)}</div>
        {attachmentBasePath && <>
          <div className="my-3 h-px bg-edge" />
          <input ref={coverInputRef} type="file" accept="image/*" className="hidden" aria-label="Upload board cover image" onChange={handleCoverFileChange} />
          <button type="button" disabled={uploadingCover} className="flex h-8 w-full items-center justify-center gap-2 rounded-ui-sm border border-edge text-ui-xs hover:bg-black/10 disabled:opacity-50" onClick={() => coverInputRef.current?.click()}>
            <ImagePlus size={ICON_SIZE.sm} />{uploadingCover ? 'Uploading…' : (coverUrl ? 'Replace image…' : 'Upload image…')}
          </button>
          {coverUrl && (
            <button type="button" className="mt-2 flex h-8 w-full items-center justify-center gap-2 rounded-ui-sm border border-edge text-ui-xs hover:bg-black/10" onClick={() => { onChange({ coverAttachmentId: null, coverImage: null }); setPicker(null); }}>
              <Trash2 size={ICON_SIZE.sm} />Remove image
            </button>
          )}
          {coverUploadError && <p className="mt-2 text-xs text-red-500">{coverUploadError}</p>}
        </>}
      </>}
    </ContextMenuSurface>, document.body)}
  </div>;
}

interface BoardNodeMenuProps extends Omit<ItemMenuProps, 'item'> {
  contextItem: ToolItem;
  onUpdateItemData: (id: string, patch: ItemData) => void;
  onMoveToBoard?: () => void;
  onOpenInNewTab?: () => void;
  onCopyBoardLink?: () => void;
  boardReferenceAvailable?: boolean;
  onFindOriginalBoard?: () => void;
  onGroupIntoColumn?: () => void;
  onCreateShortcut?: () => void;
  templateMenuActive?: boolean;
  canChangeBoardTemplate?: boolean;
  getBoardTemplateState?: (boardId: string) => Promise<{ isTemplate: boolean } | null> | { isTemplate: boolean } | null;
  onSetBoardTemplate?: (boardId: string, isTemplate: boolean, wasTemplate?: boolean) => unknown;
  sidebarMenu?: boolean;
}

export function BoardNodeMenu({
  contextItem, onUpdateItemData, onOpenInNewTab, onCopyBoardLink, boardReferenceAvailable, onCut, onCopy, onDuplicate,
  onFindOriginalBoard, onDelete, onRename, onGroupIntoColumn, onToggleLock, onSendToFront,
  onSendToBack, onCreateShortcut, selectionHasUnsorted, canPasteStyles, onPasteStyles, onMoveToBoard,
  templateMenuActive, canChangeBoardTemplate, getBoardTemplateState, onSetBoardTemplate, sidebarMenu = false
}: BoardNodeMenuProps) {
  const data = contextItem.data || {};
  const [templateState, setTemplateState] = useState<{ isTemplate: boolean } | null>(null);

  useEffect(() => {
    let current = true;
    if (!templateMenuActive || !canChangeBoardTemplate || contextItem.type !== 'board'
      || typeof getBoardTemplateState !== 'function') return () => { current = false; };
    Promise.resolve(getBoardTemplateState(contextItem.id)).then(state => {
      if (current) setTemplateState(state || null);
    }).catch(() => { if (current) setTemplateState(null); });
    return () => { current = false; };
  }, [canChangeBoardTemplate, contextItem.id, contextItem.type, getBoardTemplateState, templateMenuActive]);

  if (sidebarMenu) return <div className="w-full">
    <BoardReferenceMenuRows item={contextItem} available={boardReferenceAvailable} onOpenInNewTab={onOpenInNewTab} onCopyBoardLink={onCopyBoardLink} onCreateShortcut={onCreateShortcut} onFindOriginalBoard={onFindOriginalBoard} />
    {canChangeBoardTemplate && <ContextMenuRow disabled={!templateState || typeof onSetBoardTemplate !== 'function'} onClick={() => onSetBoardTemplate?.(contextItem.id, !templateState?.isTemplate, templateState?.isTemplate)}>{templateState?.isTemplate ? 'Revert Template to Board' : 'Convert to Template'}</ContextMenuRow>}
    <ContextMenuDivider margin={4} />
    <LockActionRow locked={Boolean(data.locked)} onToggleLock={onToggleLock} />
    <FlatLayerActionRows selectionHasUnsorted={selectionHasUnsorted} onSendToFront={onSendToFront} onSendToBack={onSendToBack} />
    <ItemMetadataFooter data={data} />
  </div>;

  return (
    <div className="w-full">
      <ClipboardActionRows onCut={onCut} onCopy={onCopy} onDuplicate={onDuplicate} onDelete={onDelete} onMoveToBoard={onMoveToBoard}
        canPasteStyles={canPasteStyles} onPasteStyles={onPasteStyles} />
      <ContextMenuDivider margin={4} />
      <RenameActionRow item={contextItem} onRename={onRename} />
      <BoardReferenceMenuRows item={contextItem} available={boardReferenceAvailable} onOpenInNewTab={onOpenInNewTab} onCopyBoardLink={onCopyBoardLink} onCreateShortcut={onCreateShortcut} onFindOriginalBoard={onFindOriginalBoard} />
      <ContextMenuDivider margin={4} />
      <ContextMenuRow onClick={onGroupIntoColumn}>Group into Column</ContextMenuRow>
      <ContextMenuDivider margin={4} />
      <LockActionRow locked={Boolean(data.locked)} onToggleLock={onToggleLock} />
      <FlatLayerActionRows selectionHasUnsorted={selectionHasUnsorted} onSendToFront={onSendToFront} onSendToBack={onSendToBack} />
      <ContextMenuDivider margin={4} />
      <ContextMenuDisclosure id="board-icon-color-options" label={<><span>Edit Icon &amp; Color</span><ChevronRight size={ICON_SIZE.sm} /></>}>
        <div>
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider" style={{ opacity: 0.7 }}><Palette size={ICON_SIZE.sm} /> Color</div>
          <div className="grid grid-cols-8 gap-1.5">
            {boardColorOptions.map((color) => (
              <button type="button" role="menuitem" tabIndex={-1} key={color} aria-label={`Set board color ${color}`} aria-pressed={data.color === color} className={`h-6 w-6 rounded-full border border-transparent hover:scale-110 ${data.color === color ? 'ring-2 ring-accent ring-offset-1' : ''}`} style={{ backgroundColor: color }} onClick={() => onUpdateItemData(contextItem.id, { ...data, color, secondaryColor: null, autoColorIndex: null })} />
            ))}
          </div>
        </div>
        <div>
          <div className="mb-2 text-xs font-semibold uppercase tracking-wider" style={{ opacity: 0.7 }}>Icon</div>
          <div className="grid grid-cols-4 gap-1.5">
            {boardIconOptions.map((option) => {
              const Icon = option.icon;
              return <button type="button" role="menuitem" tabIndex={-1} key={option.value} aria-label={`Set board icon ${option.label}`} aria-pressed={!data.coverAttachmentId && !data.coverImage && data.icon === option.value} className={`flex h-8 items-center justify-center rounded border ${!data.coverAttachmentId && !data.coverImage && data.icon === option.value ? 'border-accent text-accent' : 'border-transparent'}`} onClick={() => onUpdateItemData(contextItem.id, { ...data, icon: option.value, coverAttachmentId: null, coverImage: null })}><Icon size={ICON_SIZE.md} /></button>;
            })}
          </div>
        </div>
      </ContextMenuDisclosure>
      <ContextMenuDivider margin={4} />
      {canChangeBoardTemplate && contextItem.type === 'board' && <ContextMenuRow
        disabled={!templateState || typeof onSetBoardTemplate !== 'function'}
        title={!templateState ? 'Board status is loading or unavailable' : undefined}
        onClick={() => onSetBoardTemplate?.(contextItem.id, !templateState?.isTemplate, templateState?.isTemplate)}
      >{templateState?.isTemplate ? 'Revert Template to Board' : 'Convert to Template'}</ContextMenuRow>}
      <ItemMetadataFooter data={data} />
    </div>
  );
}

export const boardCard: CardDefinition = { type: 'board', capabilities: cardCapabilities.board, component: BoardNodeCard, unsortedComponent: UnsortedBoardCard, sidebar: boardSidebar, createTool: () => new BoardNodeTool(), menu: boardMenu, toolbar: boardToolbar };

export const shortcutCard: CardDefinition = { type: 'shortcut', capabilities: cardCapabilities.shortcut, component: ShortcutCard, unsortedComponent: UnsortedBoardCard, sidebar: boardSidebar, createTool: () => new ShortcutTool(), menu: shortcutMenu, hidden: true };
