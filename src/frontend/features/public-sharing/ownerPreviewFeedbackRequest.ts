import { BOARD_OPERATION_PROTOCOL_HEADER, BOARD_OPERATION_PROTOCOL_VERSION } from '../../../shared/config/boardProtocol';
import { publishPreviewFeedbackOperationsPath } from '../../../shared/api/routes';

export const postOwnerPreviewFeedback = async (rootId: any, boardId: any, request: any) => {
  const response = await fetch(publishPreviewFeedbackOperationsPath(rootId, boardId), {
    method: 'POST', credentials: 'same-origin', cache: 'no-store',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json',
      [BOARD_OPERATION_PROTOCOL_HEADER]: String(BOARD_OPERATION_PROTOCOL_VERSION) },
    body: JSON.stringify(request)
  });
  const data = await response.json().catch((): any => null);
  return { response, data };
};

export const ownerPreviewFeedbackError = (response: any, data: any, fallback: string) =>
  Object.assign(new Error(data?.error || fallback), { status: response.status, code: data?.code });

export const isRejectedOwnerPreviewFeedback = (error: any) => [400, 409, 413].includes(error?.status)
  || (error?.status === 404 && error?.code === 'OWNER_PREVIEW_COMMENT_TARGET_GONE');
