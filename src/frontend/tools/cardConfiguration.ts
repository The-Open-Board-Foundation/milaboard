import type { CardToolbarId } from '../../shared/domain/toolbar';
import type { BoardItemType } from '../../shared/domain/itemTypes';
import type { ComponentType, ElementType, MouseEvent, ReactNode } from 'react';
import type { ItemPresentationEntry } from '../features/items/ItemPresentationActionsContext';
import type { Editor } from '@tiptap/core';

/** Presentation state for the selected item. Fields depend on the card type. */
export interface SidebarPresentation {
  type?: string;
  containerId?: string | null;
  collapsed?: boolean;
  detailView?: boolean;
  captionAvailable?: boolean;
  captionVisible?: boolean;
  cellSelected?: boolean;
  titleVisible?: boolean;
  selectedTaskId?: string | null;
  selectedTaskShowDueDate?: boolean;
  setCollapsed?: (collapsed: boolean) => void;
  toggleCaption?: () => unknown;
  toggleDisplayMode?: () => unknown;
  toggleTitle?: () => unknown;
  toggleTaskDueDate?: (show: boolean) => unknown;
  openAssignments?: () => unknown;
}

export interface CardSidebarSlots {
  presentation: SidebarPresentation;
  mode: string;
  color: ReactNode;
  shared: ReactNode;
  formatting: ReactNode;
  TableEditorFormatMenu?: ComponentType<{ editor: Editor; openLink: boolean; onClose: () => void }>;
  reaction: ReactNode;
  noteActions?: { labels: ReactNode; comment: ReactNode; github: ReactNode };
  extra: ReactNode;
  disabled: boolean;
  pending: boolean;
  canWrite: boolean;
  onMore: (event: MouseEvent<HTMLElement>, fromSelectedCard?: boolean) => void;
  onRename?: () => void;
}

export interface CardPresentationDefinition {
  selection?: 'root' | 'any';
  background?: (data: ItemData) => string | null;
  sidebarRename?: boolean;
  canCollapse?: (entry: ItemPresentationEntry) => boolean;
  canComment?: (data: ItemData) => boolean;
  canReact?: (entry: ItemPresentationEntry) => boolean;
  taskActions?: (entry: ItemPresentationEntry) => {
    dueVisible: boolean;
    onToggleDueDate?: (show: boolean) => unknown;
    onAssign?: () => unknown;
  } | undefined;
  taskComment?: (entry: ItemPresentationEntry, editorMode: string) => (() => unknown) | undefined;
  finishEditing?: (entry: ItemPresentationEntry) => boolean | Promise<boolean> | undefined;
}

export interface CardSidebarDefinition {
  captionVisible?: (data: ItemData | null | undefined) => boolean;
  appearance?: Readonly<Record<string, {
    read: (data: ItemData) => unknown;
    write: (data: ItemData, value: any) => ItemData;
  }>>;

  /** The color control offers a card background. */
  supportsBackground?: boolean;
  /** The card has no background color, so the control hides it. */
  hidesBackground?: boolean;
  hideBackgroundWhileEditing?: boolean;
  labelEditorMode?: string;
  /** 'none' hides the color control. 'swatch' uses the color card's own control. */
  colorControl?: 'none' | 'swatch';
  selected: (slots: CardSidebarSlots) => ReactNode;
  editing: (slots: CardSidebarSlots) => ReactNode;
}

export interface CardMenuDefinition {
  sidebar?: 'root' | 'any';
  sidebarGitHub?: boolean;
  sidebarLink?: boolean;
  sidebarTask?: boolean;
  syncedCopy?: boolean;
  copyLinkAddress?: boolean;
  rename?: boolean;
  conversionLabel?: string;
  boardReference?: boolean;
  template?: boolean;
}

export interface ToolbarAppearance {
  label: string;
  icon: ElementType;
  accent?: string;
  bareIcon?: boolean;
  iconClass?: string;
  tileClass?: string;
}

export interface CardToolbarActivation {
  createDocument?: () => void;
}

export interface ToolbarDestination {
  locale?: string;
  createdAt?: string | number;
  palette?: string[];
  items?: ToolItem[];
}

export interface ToolbarDefinition extends ToolbarAppearance {
  id: CardToolbarId;
  available?: boolean;
  /** Return fresh overrides for this creation variant. */
  createData?: () => ItemData;
  previewSize?: Size;
  paletteDefaults?: (hex: string, display: string) => ItemData | null;
  acceptsDragData?: (data: unknown) => boolean;
  destinationDefaults?: (data: ItemData, destination: ToolbarDestination) => ItemData;
  attachComment?: boolean;
  /** Override a toolbar click. Drag and context menu placement still use the card type. */
  activate?: (context: CardToolbarActivation) => void;
}

// What one card type provides. The registry builds every lookup from this.
export interface CardDefinition {
  type: BoardItemType;
  sidebar: CardSidebarDefinition;
  menu?: CardMenuDefinition;
  presentation?: CardPresentationDefinition;
  /** Draws the card. The tool's render() only creates this component. */
  component: ComponentType<CardProps>;
  /** Optional compact preview for the Unsorted panel. */
  unsortedComponent?: ComponentType<CardProps>;
  createTool: () => CardTool;
  /** Hidden types get no entry in the tools list, only the registry lookup. */
  hidden?: boolean;
  editOnCreate?: boolean;
  toolbar?: readonly ToolbarDefinition[];
}

export type { Attachment, CanvasTransform, CardPointerEvent, CommentActions, DrawingMode, DrawPoint, DrawStroke, ItemData, ResizeContext, Size, ToolContext, ToolItem, UpdateItemData } from './toolContext';
import type { ItemData, Size, ToolContext, ToolItem } from './toolContext';

/** Props of the component that draws a card. */
export interface CardProps {
  item: ToolItem;
  ctx: ToolContext;
}

/** What the canvas needs from every card type. */
export interface CardTool {
  type: string;
  name: string;
  icon: ReactNode;
  component: ComponentType<CardProps>;
  unsortedComponent?: ComponentType<CardProps>;
  editOnCreate: boolean;
  selectOnCreate: boolean;
  getInitialData(): ItemData;
  render(item: ToolItem, context: ToolContext): ReactNode;
  renderUnsorted(item: ToolItem, context: ToolContext): ReactNode;
  onDoubleClick(item: ToolItem, context: ToolContext): void;
  renderBadge(item: ToolItem, context: ToolContext): ReactNode;
  beginResize?(item: ToolItem, event: unknown, context: Record<string, any>): Record<string, any> | void;
  computeResize?(drag: Record<string, any>, item: ToolItem, point: { x: number; y: number }, context: Record<string, any>): ItemData | null;
}

/** Props for a sidebar control that reads the selected item's presentation. */
export interface SidebarControlProps {
  presentation: SidebarPresentation;
  disabled?: boolean;
  pending?: boolean;
  canWrite?: boolean;
}

type MenuHandler = (...args: unknown[]) => void;

/** Props shared by the item context menus. Each menu uses the handlers it needs. */
export interface ItemMenuProps {
  item: ToolItem;
  selectionHasUnsorted?: boolean;
  canPaste?: boolean;
  canPasteStyles?: boolean;
  onCut?: MenuHandler;
  onCopy?: MenuHandler;
  onDuplicate?: MenuHandler;
  onDelete?: MenuHandler;
  onRename?: MenuHandler;
  onConvert?: MenuHandler;
  onConvertColumn?: MenuHandler;
  onToggleLock?: MenuHandler;
  onSendToFront?: MenuHandler;
  onSendToBack?: MenuHandler;
  onPaste?: MenuHandler;
  onPasteStyles?: MenuHandler;
  onMoveToBoard?: MenuHandler;
  onDownload?: MenuHandler;
  onCopyLink?: MenuHandler;
  [handler: string]: unknown;
}
