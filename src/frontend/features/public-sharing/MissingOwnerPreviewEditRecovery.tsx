import { clearOwnerPreviewEditFlight } from './ownerPreviewEditRecovery';
import { Button, Banner } from '@the-open-board-foundation/milaboard-design/react';

// Lists saved comment edits whose target message no longer exists on the board.
// The owner can only discard them, because there is nothing left to apply them to.
export default function MissingOwnerPreviewEditRecovery({ actorId, rootId, boardId, records, onSaved }: any) {
  if (!records?.length) return null;
  const discard = async (record: any) => {
    const threadId = record.threadId || record.draft?.threadId || record.request?.threadId;
    const messageId = record.messageId || record.draft?.messageId || record.request?.messageId;
    clearOwnerPreviewEditFlight(actorId, rootId, boardId, threadId, messageId, record.raw, record.target || null);
    await onSaved?.();
  };
  return (
    <Banner variant="warn" role="alert" data-owner-preview-missing-edit-recovery className="rounded border border-edge bg-raised p-3 text-xs text-label">
      <p className="font-semibold">
        {records.length === 1 ? 'A saved comment edit' : `${records.length} saved comment edits`} could not be applied because the comment was removed.
      </p>
      <ul className="mt-2 space-y-1">
        {records.map((record: any, index: number) => (
          <li key={record.raw || index} className="flex items-center justify-between gap-2">
            <span>{record.invalid ? record.error || 'Unreadable saved edit.' : 'Edit for a removed comment.'}</span>
            <Button type="button" variant="ghost" size="small" onClick={() => void discard(record)} className="rounded px-2 py-1 font-semibold hover:bg-hover-soft">Discard</Button>
          </li>
        ))}
      </ul>
    </Banner>
  );
}
