export interface CardCapabilities {
  boardReference?: boolean;
  readOnlyOpen?: boolean;
  readOnlyMenu?: boolean;
  line?: boolean;
  container?: boolean;
  unsorted?: boolean;
  attachedComments?: boolean;
  reactions?: boolean;
  gitAttachments?: boolean;
}

export interface GeometryData { [key: string]: unknown; type?: string; width?: number; height?: number; widthGU?: number; minHeight?: number; minHeightGU?: number; maxHeightGU?: number; autoHeight?: boolean; imageAspectRatio?: number; imageFrameAspectRatio?: number; originalWidth?: number; originalHeight?: number; scaleStrokes?: boolean; collapsed?: boolean; media?: { width?: number; height?: number }; displayMode?: string }
export type GeometryAttachments = Record<string, { mimeType?: unknown }>;
export interface CardPlacement {
  id: string;
  section: 'cards' | 'more';
  order: number;
  defaultVisible?: boolean;
  keepVisible?: boolean;
  iconShape?: 'medium' | 'document';
  moreBefore?: string;
}

export type ItemRecord = Record<string, unknown>;
export interface ValidationContext {
  allowRedactedShortcut: boolean;
  validateChild: (card: unknown) => string | null;
}

type Dimensions = { width: number; height: number };
interface ColumnContext {
  data: GeometryData;
  saved: Dimensions;
  rowWidth: number;
  interfaceScale: number;
  attachments?: GeometryAttachments;
  getColumnSketchDimensions: typeof import('../domain/columnCardGeometry').getColumnSketchDimensions;
}

export type CardSurfaceKind = 'framed' | 'raised' | 'elevated' | 'icon' | 'comment' | 'line' | 'swatch';

export type SearchAttachments = Map<string, { name?: unknown }> | Record<string, { name?: unknown }>;
export interface LinearData extends ItemRecord {
  title?: string;
  label?: string;
  url?: string;
  description?: string;
}

export interface SharedCardDefinition {
  searchParts?: (data: ItemRecord, attachments?: SearchAttachments) => unknown[];
  searchLabel?: (data: ItemRecord, display: () => string, attachments?: SearchAttachments) => string;
  indexText?: (data: ItemRecord, collect: (fields: ItemRecord) => string) => string;
  toLinearExport?: (data: LinearData, context: {
    format: 'text' | 'markdown';
    renderChild: (child: unknown) => string;
    renderBoard: (label?: string) => string | undefined;
    evaluateFormulas: typeof import('../../cards/table/tableFormulaEngine').evaluateTableFormulas;
  }) => string;
  toWordBlocks?: (data: LinearData, context: {
    renderChild: (child: unknown) => unknown[];
    renderBoard: (label?: string) => unknown[];
  }) => unknown[];
  surface: CardSurfaceKind | ((data: GeometryData, attachments?: GeometryAttachments) => CardSurfaceKind);
  dragShadow?: boolean;
  unsortedFrame?: 'card' | 'panel' | 'panelWithCardSelection';
  unsortedDarkElevation?: boolean;
  type: string;
  order: number;
  domainOrder?: number;
  capabilities: CardCapabilities;
  validateData: (item: ItemRecord, data: ItemRecord, context: ValidationContext) => string | null;
  validationPhase?: 'beforeFields' | 'beforeComments';
  labelErrorName?: string;
  acceptsDuplicatePrompt?: boolean;
  geometry: {
    defaults: Dimensions & { widthGU?: number; minHeight?: number };
    emptyColumnSlotHeight?: (context: ColumnContext) => number | undefined;
    column?: (context: ColumnContext) => import('../domain/columnCardGeometry').ColumnRowGeometry | null;
    isOrdinaryFile?: (data: GeometryData, attachments?: GeometryAttachments) => boolean;
    measure?: (data: GeometryData, fallback: Dimensions, scale: number, attachments?: GeometryAttachments, unsorted?: boolean) => Dimensions | null;
  };
  toolbar: readonly CardPlacement[];
}

// Card modules extend this interface to preserve literal types without a central list.
export interface CardModules {}
export type CardType = keyof CardModules;
export type ToolbarId = CardModules[CardType]['toolbar'][number]['id'];
