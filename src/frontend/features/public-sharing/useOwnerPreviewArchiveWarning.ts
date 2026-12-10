import { useEffect, useState } from 'react';
import { hasOwnerPreviewFeedbackArchiveFailure } from './ownerPreviewFeedbackArchive';

const EVENT_NAME = 'milaboard-owner-preview-feedback-archive-status';
const WARNING = 'Shared recovery storage is unavailable. This draft is saved in this tab. New requests are blocked until the archive is available.';

const matches = (detail: any, identity: any) => detail?.actorId === identity.actorId
  && detail.rootId === identity.rootId && detail.boardId === identity.boardId
  && detail.kind === identity.kind
  && JSON.stringify(detail.scopeId ?? null) === JSON.stringify(identity.scopeId ?? null)
  && (identity.threadId === undefined || detail.threadId === identity.threadId)
  && (identity.messageId === undefined || detail.messageId === identity.messageId);

const archiveIdentityKey = (identity: any) => JSON.stringify([identity?.actorId, identity?.rootId, identity?.boardId,
    identity?.kind, identity?.scopeId ?? null, identity?.threadId, identity?.messageId]);

export default function useOwnerPreviewArchiveWarning(identity: any) {
  const identityKey = archiveIdentityKey(identity);
  const [status, setStatus] = useState(() => ({
    identityKey,
    warning: identity?.actorId && identity.rootId && identity.boardId && identity.kind
      && hasOwnerPreviewFeedbackArchiveFailure(identity) ? WARNING : ''
  }));
  useEffect(() => {
    if (!identity?.actorId || !identity.rootId || !identity.boardId || !identity.kind) return undefined;
    const handleStatus = (event: any) => {
      if (!matches(event.detail, identity)) return;
      setStatus({ identityKey, warning: event.detail.phase === 'failed' ? WARNING : '' });
    };
    window.addEventListener(EVENT_NAME, handleStatus);
    return () => window.removeEventListener(EVENT_NAME, handleStatus);
  }, [identityKey, identity]);
  if (status.identityKey === identityKey) return status.warning;
  return identity?.actorId && identity.rootId && identity.boardId && identity.kind
    && hasOwnerPreviewFeedbackArchiveFailure(identity) ? WARNING : '';
}
