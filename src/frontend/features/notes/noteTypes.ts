/** The attributes of a rich text node or mark. They differ for each node type. */
export type NodeAttrs = Record<string, unknown>;

export interface NoteMark {
  type: string;
  attrs?: NodeAttrs;
}

/** One node of the rich text document tree. */
export interface NoteNode {
  type?: string;
  text?: string;
  attrs?: NodeAttrs;
  marks?: NoteMark[];
  content?: readonly NoteNode[];
}

/** The note fields used by the card and editor. */
export interface NoteData {
  content?: NoteNode;
  autoHeight?: boolean;
  minHeight?: number;
  height?: number;
  minHeightGU?: number;
  maxHeightGU?: number;
  backgroundColor?: string | null;
  color?: string | null;
}

export interface TextRange {
  from: number;
  to: number;
}
