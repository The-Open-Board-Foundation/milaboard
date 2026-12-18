import type { BoardRevisionDelta } from '../../../shared/domain/boardDelta';

export interface OperationPublication {
  changedBoardIds?: string[];
  referenceAccessChangedBoardIds?: string[];
  searchAccessChangedBoardIds?: string[];
  searchAccessChangedUserIds?: string[];
  searchAccessRecipientLookupFailed?: boolean;
  deltas?: Map<string, BoardRevisionDelta>;
  boardEvents?: { boardId: string; message: string }[];
}
