import type { NoteData, NoteNode } from '../../frontend/features/notes/noteTypes';

/** Saved fields used by a document card. */
export interface DocumentData extends NoteData {
  title?: string;
  displayMode?: 'ICON_VIEW' | 'DETAIL_VIEW';
  caption?: NoteNode;
  showCaption?: boolean;
}
