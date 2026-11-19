import type { ElementType, MouseEvent, ReactNode } from 'react';

/** Presentation state for the selected item. Fields depend on the card type. */
export interface SidebarPresentation {
  containerId?: string | null;
  collapsed?: boolean;
  detailView?: boolean;
  [key: string]: any;
}

export interface CardSidebarSlots {
  presentation: SidebarPresentation;
  mode: string;
  color: ReactNode;
  shared: ReactNode;
  formatting: ReactNode;
  reaction: ReactNode;
  extra: ReactNode;
  disabled: boolean;
  pending: boolean;
  canWrite: boolean;
  onBack: () => void;
  onMore: (event: MouseEvent<HTMLElement>) => void;
}

export interface CardSidebarDefinition {
  selected: (slots: CardSidebarSlots) => ReactNode;
  editing: (slots: CardSidebarSlots) => ReactNode;
}

export interface CardMenuDefinition {
  syncedCopy?: boolean;
  copyLinkAddress?: boolean;
  rename?: boolean;
  conversionLabel?: string;
  boardReference?: boolean;
  template?: boolean;
}

export interface ToolbarDefinition {
  id?: string;
  type: string;
  label?: string;
  icon?: ElementType;
  draggable?: boolean;
  available?: boolean;
  accent?: string;
  bareIcon?: boolean;
  action?: string;
  settingsGroup?: string;
  iconClass?: string;
  tileClass?: string;
  editOnCreate?: boolean;
}

// What one card type provides. The registry builds every lookup from this.
export interface CardDefinition {
  type: string;
  sidebar: CardSidebarDefinition;
  menu?: CardMenuDefinition;
  createTool: () => CardTool;
  /** Hidden types get no entry in the tools list, only the registry lookup. */
  hidden?: boolean;
  toolbar?: ToolbarDefinition;
  moreToolbars?: ToolbarDefinition[];
}

/** A board item as a tool sees it. */
export interface ToolItem {
  id: string;
  type: string;
  data: Record<string, any>;
  [key: string]: any;
}

/** Per-render state the canvas passes to a tool. Other keys are tool specific. */
export interface ToolContext {
  isSelected?: boolean;
  isPreview?: boolean;
  isTrashPreview?: boolean;
  isEditing?: boolean;
  isUnsorted?: boolean;
  isColumnCard?: boolean;
  isDropTarget?: boolean;
  isBeingDragged?: boolean;
  readOnly?: boolean;
  setEditing?: (editing: boolean) => void;
  updateItemData?: (id: string, update: (data: any) => any) => void;
  [key: string]: any;
}

/** What the canvas needs from every card type. */
export interface CardTool {
  type: string;
  name: string;
  icon: ReactNode;
  editOnCreate: boolean;
  selectOnCreate: boolean;
  getInitialData(): Record<string, any>;
  render(item: ToolItem, context: ToolContext): ReactNode;
  onDoubleClick(item: ToolItem, context: ToolContext): void;
  renderBadge(item: ToolItem, context: ToolContext): ReactNode;
}

/** Props for a sidebar control that reads the selected item's presentation. */
export interface SidebarControlProps {
  presentation: SidebarPresentation;
  disabled?: boolean;
  pending?: boolean;
  canWrite?: boolean;
}

type MenuHandler = (...args: any[]) => void;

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
