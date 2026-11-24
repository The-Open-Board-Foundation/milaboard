import { useRef, useState } from 'react';
import { getBoardIdFromPath, getInvitationFromPath, getSharedBoardIdFromPath, isFilePreviewPath } from '../../lib/routes';

export function useWorkspaceRouting() {
  const [sharedBoardMode, setSharedBoardMode] = useState(() => Boolean(getSharedBoardIdFromPath() || getInvitationFromPath()));
  const [currentBoardId, setCurrentBoardId] = useState(() => getBoardIdFromPath());
  const [boardDataEnabled, setBoardDataEnabled] = useState(() => !isFilePreviewPath());
  const [fileRouteActorKey, setFileRouteActorKey] = useState(null);
  const [filePreviewOverlayOpen, setFilePreviewOverlayOpen] = useState(() => isFilePreviewPath());
  const [inviteNotice, setInviteNotice] = useState('');
  const inviteHandledRef = useRef(false);
  const initialInvitation = getInvitationFromPath();
  const invitationRef = useRef(initialInvitation);
  const inviteTokenRef = useRef(new URLSearchParams(window.location.search).get('invite') || initialInvitation?.token);
  return {
    sharedBoardMode, setSharedBoardMode, currentBoardId, setCurrentBoardId,
    boardDataEnabled, setBoardDataEnabled, fileRouteActorKey, setFileRouteActorKey,
    filePreviewOverlayOpen, setFilePreviewOverlayOpen, inviteNotice, setInviteNotice,
    inviteHandledRef, invitationRef, inviteTokenRef
  };
}
