export const MAX_BOARD_DELTA_REPLACEMENTS = 32;
export const MAX_BOARD_DELTA_BYTES = 64 * 1024;

export interface BoardItemReplacement {
  id: string;
  type: string;
  x: number;
  y: number;
  section: string;
  data: Record<string, unknown>;
  revision: number;
}

export interface BoardRevisionDelta {
  boardId: string;
  operationEpoch: string;
  baseRevision: number;
  revision: number;
  replacements: BoardItemReplacement[];
}

export interface BoardDeltaMessage extends BoardRevisionDelta {
  type: 'board.delta';
  namespace: 'shared' | 'owner';
}
