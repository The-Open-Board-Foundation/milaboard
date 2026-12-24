import type { MouseEvent, PointerEvent, RefObject, SyntheticEvent } from 'react';
import type { TodoTask } from '../../shared/domain/todoContent';
import type { CardTool } from './cardConfiguration';
import type { NestedSelection, SelectionTarget } from '../features/boards/nestedSelection';
export type { NestedSelection } from '../features/boards/nestedSelection';

/**
 * Saved data of an item. The fields differ for each card type, and data
 * patches add or drop fields, so this stays an open record.
 */
export type ItemData = Record<string, any>;

export interface DraggedTodoTask {
  todoId: string;
  containerId: string;
  task: TodoTask;
  index: number;
  height: number;
  placeholderId: string;
  depths: ReadonlyMap<string, number>;
}

export interface DraggedColumnCard {
  columnId: string;
  slots: Array<{ card: ToolItem; index: number; height: number }>;
  otherColumns?: DraggedColumnCard[];
}

export const getDraggedColumnCard = (drag: DraggedColumnCard | null | undefined, columnId: string) =>
  drag?.columnId === columnId ? drag : drag?.otherColumns?.find(column => column.columnId === columnId) ?? null;

/** A board item as a tool sees it. */
export interface ToolItem {
  id: string;
  type: string;
  data: ItemData;
  x?: number;
  y?: number;
  section?: string;
  revision?: number;
  /** Set on cards inside a column. */
  columnId?: string;
  /** Set on cards that a hidden connection line points to. */
  connectionHidden?: boolean;
  connectionDimensions?: Size;
}

export interface Attachment {
  pendingUpload?: boolean;
  id: string;
  name: string;
  size: number;
  mimeType: string;
  createdAt?: string;
}

export interface Size {
  width: number;
  height: number;
}

export interface CanvasTransform {
  x: number;
  y: number;
  scale: number;
}

/** Saves a change to the data of one item. The updater gets the old data. */
export type UpdateItemData = (id: string, update: (data: ItemData) => ItemData) => void;

export type CardPointerEvent = PointerEvent<HTMLElement> | MouseEvent<HTMLElement> | SyntheticEvent;

/** Board services that comment threads need. Members are the ones cards use. */
export interface CommentActions {
  actorId: string | null;
  canWrite: boolean;
  canWriteItems: boolean;
  hasPending: boolean;
  scopeKey: string;
  scopeToken: string;
  isCurrent: (token?: unknown) => boolean;
  onCommentNotice?: (message: string) => void;
  sendItemReaction?: (request: Record<string, unknown>) => unknown;
  sendTaskAssignment?: (request: Record<string, unknown>) => Promise<boolean> | boolean;
  authorName?: string;
  consumeAttachedThreadRequest?: (token: unknown) => void;
  selectAttachedThread?: (target: unknown) => void;
  send?: (request: Record<string, unknown>) => Promise<boolean> | boolean;
  sendTaskCut?: (request: Record<string, unknown>) => Promise<boolean> | boolean;
  sendTablePaste?: (request: Record<string, unknown>) => unknown;
  deleteTodoTasks?: (request: Record<string, unknown>) => Promise<boolean> | boolean;
  createTaskCutMutationId?: () => string;
  getCurrentAttachedThread?: (...args: unknown[]) => ItemData | null;
  detachAttachedThread?: (...args: unknown[]) => unknown;
  transferAttachedThread?: (...args: unknown[]) => unknown;
  requestAttachedThread?: (request: Record<string, unknown>) => unknown;
  openAttachedThread?: (...args: unknown[]) => unknown;
  findAttachedDropTarget?: (...args: unknown[]) => ItemData | null;
  clearAttachedUnsortedHover?: () => void;
  updateAttachedUnsortedHover?: (...args: unknown[]) => void;
  clearAttachedThreadSelection?: () => void;
  attachedThreadSelection?: ItemData | null;
  attachedOpenRequest?: ItemData | null;
}

/** Names the item that a pinned comment thread belongs to. */
export interface AttachedCommentTarget {
  rootItemId: string;
  hostItemId?: string;
  cardId?: string;
  taskId?: string;
  threadId?: string;
}

/** Where a copied task assignment comes from. */
export interface TaskAssignmentCopySource {
  boardId: string;
  namespace: string;
  ownerUserId: string;
}

/** Actions for the owner preview of shared feedback. */
export interface OwnerPreviewActions {
  actorId?: string;
  rootId?: string;
  boardId?: string;
  [key: string]: unknown;
}

export interface ColumnDisplay {
  getCollapsed?: (item: ToolItem) => boolean;
  setCollapsed?: (item: ToolItem, collapsed: boolean) => boolean;
  selectedTopLevelIds?: string[];
  setSelectionTargets?: (targets: SelectionTarget[], includeTopLevel?: boolean) => void;
}

export interface ResizeContext {
  snapDelta?: (value: number) => number;
  snapEnabled?: boolean;
  gridSize?: number;
  viewportScale?: number;
}

/** One point of a stroke, in canvas units. */
export interface DrawPoint {
  x: number;
  y: number;
  [field: string]: unknown;
}

/** One pen stroke. */
export interface DrawStroke {
  id?: string;
  color?: string;
  size?: number;
  points: DrawPoint[];
  [field: string]: unknown;
}

export interface DrawingMode {
  tool?: string;
  itemId: string;
  columnId?: string | null;
  strokes?: DrawStroke[];
  [key: string]: unknown;
}

/** Per-render state the canvas passes to a tool. */
export interface ToolContext {
  // State of this card
  isSelected?: boolean;
  isMixedSelected?: boolean;
  isPreview?: boolean;
  isTrashPreview?: boolean;
  isEditing?: boolean;
  allowSelectedNoteClick?: boolean;
  isUnsorted?: boolean;
  isColumnCard?: boolean;
  isDropTarget?: boolean;
  columnDropCard?: Pick<ToolItem, 'type' | 'data'> | null;
  columnDropIndex?: number | null;
  draggedTodoTask?: DraggedTodoTask | null;
  draggedColumnCard?: DraggedColumnCard | null;
  isToolbarDropTarget?: boolean;
  isBeingDragged?: boolean;
  isOverValidDropTarget?: boolean;
  readOnly?: boolean;
  columnId?: string | null;
  // Presentation
  itemPresentationKey?: string;
  itemPresentationScope?: string;
  presentationActive?: boolean;
  presentationHideComments?: boolean;
  presentationFocusEnabled?: boolean;
  presentationFocusCardId?: string | null;
  presentationContainerId?: string | null;
  onFocusPresentationItem?: (item: ToolItem, containerId: string | null, event?: CardPointerEvent) => void;
  // Geometry
  transform?: CanvasTransform;
  interfaceScale?: number;
  availableWidth?: number;
  previewAvailableWidth?: number;
  parentWidthGU?: number;
  getItemDimensions?: (item: ToolItem, fallbackSize?: number, interfaceScale?: number) => Size;
  theme?: string;
  // Board data
  attachments?: Map<string, Attachment> | Record<string, Attachment>;
  attachmentBasePath?: string;
  childCounts?: Record<string, { boardCount?: number; cardCount?: number; fileCount?: number; isTemplate?: boolean } | undefined>;
  childCount?: { boardCount?: number; cardCount?: number; fileCount?: number; isTemplate?: boolean } | null;
  referenceUnavailable?: boolean;
  itemById?: Map<string, ToolItem>;
  onArrowCurveStart?: (event: CardPointerEvent, item: ToolItem, ...rest: unknown[]) => void;
  onArrowAnchorStart?: (event: CardPointerEvent, item: ToolItem, ...rest: unknown[]) => void;
  onArrowMoveStart?: (event: CardPointerEvent, item: ToolItem, ...rest: unknown[]) => void;
  // Settings
  tableLocale?: string;
  currencyDefault?: string;
  titleTodoLists?: boolean;
  deleteCompletedTasks?: boolean;
  doubleClickNotes?: boolean;
  use24HourTime?: boolean;
  showDownloadLinks?: boolean;
  publicFileDetailNavigation?: boolean;
  // Actions
  setEditing?: (editing: boolean) => void;
  updateItemData?: UpdateItemData;
  openBoard?: (boardId: string) => void;
  onDelete?: () => boolean | void;
  onResizeStart?: (event: CardPointerEvent, item: ToolItem) => void;
  onLinkStart?: (event: CardPointerEvent, item: ToolItem) => void;
  onShowContextMenu?: (event: CardPointerEvent, item: ToolItem, isSelected?: boolean) => void;
  onOpenFilePreview?: (item: ToolItem, event?: CardPointerEvent) => void;
  onBoardReferenceGesture?: (item: ToolItem, event: CardPointerEvent, kind: 'click' | 'doubleClick') => boolean | void;
  getFileDownloadUrl?: (item: ToolItem, attachment: Attachment) => string;
  setDrawingMode?: (mode: DrawingMode | null) => void;
  drawingMode?: DrawingMode | null;
  liveDrawingTargetCardKeys?: Set<string>;
  isSpacePressed?: () => boolean;
  beginContentInteraction?: (...args: unknown[]) => unknown;
  endContentInteraction?: (...args: unknown[]) => unknown;
  resizeContext?: ResizeContext;
  columnDisplay?: ColumnDisplay;
  nestedSelection?: NestedSelection | null;
  searchContext?: { labelId?: string | null; query?: string; section?: string | null; containerId?: string | null; itemId?: string | null } | null;
  // Columns
  toolRegistry?: Record<string, CardTool>;
  boardRef?: RefObject<HTMLElement | null>;
  setNestedSelection?: (selection: NestedSelection | null) => void;
  setEditingItem?: (itemId: string | null) => void;
  editingCardId?: string | null;
  dropTargetBoardItemId?: string | null;
  onShowCardContextMenu?: (event: CardPointerEvent, column: ToolItem, card: ToolItem, afterSelect?: () => void) => void;
  // Comments
  commentActions?: CommentActions | null;
  attachedCommentsHidden?: boolean;
  attachedCommentTarget?: AttachedCommentTarget | null;
  attachedCommentFocusTarget?: (() => void) | null;
  attachedThreadSelected?: boolean;
  attachedPlacementMode?: boolean;
  removeAttachedThread?: () => Promise<boolean> | boolean | void;
  taskAssignmentCopySource?: TaskAssignmentCopySource | null;
  onCardDragStart?: (event: CardPointerEvent, item: ToolItem, ...rest: unknown[]) => void;
  ownerPreviewReaction?: OwnerPreviewActions | null;
  ownerPreviewReply?: OwnerPreviewActions | null;
  ownerPreviewEdit?: OwnerPreviewActions | null;
  ownerPreviewTargetRevision?: number;
  ownerPreviewParentRevision?: number;
}

/** The interface scale of the canvas. It is 1 when the context gives no valid value. */
export const getInterfaceScale = (ctx: ToolContext): number => (
  ctx.interfaceScale !== undefined && Number.isFinite(ctx.interfaceScale) && ctx.interfaceScale > 0 ? ctx.interfaceScale : 1
);

/** The width the parent allows for a card, or null when the parent sets no limit. */
export const getAvailableWidth = (ctx: ToolContext): number | null => (
  ctx.availableWidth !== undefined && Number.isFinite(ctx.availableWidth) && ctx.availableWidth > 0 ? ctx.availableWidth : null
);

const ignoreUpdate: UpdateItemData = () => {};

/** Saves item data. Does nothing in a context that cannot save, such as a preview. */
export const getUpdateItemData = (ctx: ToolContext): UpdateItemData => ctx.updateItemData ?? ignoreUpdate;

const ignoreEditing = (editing: boolean) => { void editing; };

/** Starts or stops editing. Does nothing in a context that cannot edit. */
export const getSetEditing = (ctx: ToolContext): ((editing: boolean) => void) => ctx.setEditing ?? ignoreEditing;
