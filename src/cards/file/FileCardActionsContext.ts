import { createContext } from 'react';

// Workspace and public-viewer actions shared by file cards in all sections.
export interface FileCardActions {
  uploadPlaceholder?: (itemId: string, files: FileList) => void;
  replaceImage?: (itemId: string, attachmentId: string, files: FileList, options?: { rasterOnly?: boolean }) => void;
  onPasswordRequired?: (...args: unknown[]) => void;
}

export const FileCardActionsContext = createContext<FileCardActions | null>(null);
