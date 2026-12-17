import type { NoteNode } from '../../frontend/features/notes/noteTypes';

/** Saved fields used by a file card. */
export interface FileData {
  attachmentId?: string | null;
  title?: string;
  caption?: NoteNode;
  showCaption?: boolean;
  imageAspectRatio?: number;
  width?: number;
  height?: number;
}
