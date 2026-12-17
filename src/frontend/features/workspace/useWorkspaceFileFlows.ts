import { useCallback } from 'react';
import { attachmentDownloadUrl } from '../../../cards/file/attachmentTransport';
import { getFilePreviewPath } from '../../lib/routes';

export function useWorkspaceFileFlows({ boardAttachmentPath, boardAttachments, closeContextMenu, setItemActionNotice }: any) {
  const downloadFile = useCallback((item: any) => {
    const attachmentId = item?.data?.attachmentId;
    if (!attachmentId) return;
    const link = document.createElement('a');
    link.href = attachmentDownloadUrl(boardAttachmentPath, attachmentId);
    link.download = item.data?.title || boardAttachments[attachmentId]?.name || 'file';
    link.rel = 'noreferrer';
    document.body.appendChild(link);
    link.click();
    link.remove();
    closeContextMenu();
  }, [boardAttachmentPath, boardAttachments, closeContextMenu]);
  const copyFileLink = useCallback(async (item: any) => {
    if (item?.type !== 'file' || !item.id || !item.data?.attachmentId) return;
    const previewPath = getFilePreviewPath(item.id);
    if (!previewPath) return;
    const href = new URL(previewPath, window.location.origin).href;
    try {
      await navigator.clipboard.writeText(href);
      setItemActionNotice('File link copied. Anyone who can access this board can download the file.');
    } catch {
      setItemActionNotice({ message: 'Clipboard access is blocked. Copy this link:', url: href });
    }
    closeContextMenu();
  }, [closeContextMenu, setItemActionNotice]);
  return { downloadFile, copyFileLink };
}
