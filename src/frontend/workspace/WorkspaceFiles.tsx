import { onDemandDialog } from '../components/onDemandDialog';
import {
  getBoardPathForId, getSharedBoardPath
} from '../lib/routes';
import { itemPresentationKey, nestedItemPresentationKey } from '../features/items/itemPresentationKeys';

import type { WorkspaceView } from '../AuthenticatedWorkspace';

const FilePreviewModal = onDemandDialog(() => import('../../cards/file/FilePreviewModal'), 'File preview', props => props.onClose());

const DocumentEditor = onDemandDialog(() => import('../../cards/document/DocumentEditor'), 'Document editor', props => props.onClose?.());

export function WorkspaceDocumentEditor({
  filePreviewNavigation, boardIdentity, isReadOnly, updateDocumentData, lastBoardPathRef, currentBoardId,
  breadcrumbs, homeBoardId
}: WorkspaceView['documentEditor']) {
  const document = filePreviewNavigation.document;
  const containerId = filePreviewNavigation.containerId;
  const recoveryKey = document && (containerId
    ? nestedItemPresentationKey(boardIdentity, containerId, document.id)
    : itemPresentationKey(boardIdentity, document.id));
  return (
    filePreviewNavigation.isOpen && filePreviewNavigation.isDocument && <DocumentEditor
            item={document}
            recoveryKey={recoveryKey || undefined}
            readOnly={isReadOnly}
            onUpdateData={(dataPatch: any) => updateDocumentData(filePreviewNavigation.document?.id, dataPatch)}
            onClose={() => {
              if (!filePreviewNavigation.request?.returnPath) {
                lastBoardPathRef.current = filePreviewNavigation.request?.location?.namespace === 'shared'
                  ? getSharedBoardPath(filePreviewNavigation.request.location.boardId)
                  : getBoardPathForId(currentBoardId, breadcrumbs[breadcrumbs.length - 1]?.title, homeBoardId);
              }
              filePreviewNavigation.closeFile();
            }}
            scopeKey={filePreviewNavigation.scopeKey}
            status={filePreviewNavigation.request?.phase || 'error'}
            error={filePreviewNavigation.error}
            onRetry={filePreviewNavigation.retry}
            returnFocusRef={filePreviewNavigation.returnFocusRef}
          />
  );
}

export function WorkspaceFilePreview({
  filePreviewNavigation, isReadOnly, startDrawing, uploadToFileCard, lastBoardPathRef, currentBoardId,
  breadcrumbs, homeBoardId
}: WorkspaceView['filePreview']) {
  return (
    filePreviewNavigation.isOpen && !filePreviewNavigation.isDocument && <FilePreviewModal
            path={filePreviewNavigation.path}
            attachment={filePreviewNavigation.attachment}
            item={filePreviewNavigation.item}
            canNavigateImage={filePreviewNavigation.canNavigateImage}
            onNavigateImage={filePreviewNavigation.navigateImage}
            onDrawOn={!isReadOnly ? () => {
              filePreviewNavigation.closeFile();
              startDrawing();
            } : undefined}
            onReplaceImage={!isReadOnly && filePreviewNavigation.item?.id && filePreviewNavigation.attachment?.id
              ? (file: File) => uploadToFileCard(filePreviewNavigation.item.id, filePreviewNavigation.attachment.id, [file])
              : undefined}
            scopeKey={filePreviewNavigation.scopeKey}
            title={filePreviewNavigation.title}
            status={filePreviewNavigation.request?.phase || 'error'}
            error={filePreviewNavigation.error}
            onClose={() => {
              if (!filePreviewNavigation.request?.returnPath) {
                lastBoardPathRef.current = filePreviewNavigation.request?.location?.namespace === 'shared'
                  ? getSharedBoardPath(filePreviewNavigation.request.location.boardId)
                  : getBoardPathForId(currentBoardId, breadcrumbs[breadcrumbs.length - 1]?.title, homeBoardId);
              }
              filePreviewNavigation.closeFile();
            }}
            onRetry={filePreviewNavigation.retry}
            returnFocusRef={filePreviewNavigation.returnFocusRef}
          />
  );
}
