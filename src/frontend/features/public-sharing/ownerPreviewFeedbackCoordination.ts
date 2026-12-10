import {
  beginOwnerPreviewFeedbackCoordination,
  claimOwnerPreviewFeedbackRecovery,
  getOwnerPreviewFeedbackArchiveRuntimeId,
  listOwnerPreviewCoordination,
  listOwnerPreviewFeedbackArchives,
  queueOwnerPreviewFeedbackArchiveWithLease,
  resumeOwnerPreviewFeedbackLeaseWithExactArchive,
  subscribeOwnerPreviewCoordination
} from './ownerPreviewFeedbackArchive';

const sameScope = (left: any, right: any) => JSON.stringify(left ?? null) === JSON.stringify(right ?? null);
const isSlot = (record: any, input: any) => record?.actorId === input.actorId
  && record?.rootId === input.rootId && record?.boardId === input.boardId
  && record?.kind === input.kind && sameScope(record.scopeId, input.scopeId)
  && (input.kind !== 'edit' || (record?.threadId === input.threadId && record?.messageId === input.messageId));
const validKind = (kind: any) => ['comment', 'draw', 'reply', 'reaction', 'edit'].includes(kind);

export const inspectOwnerPreviewFeedbackSlot = async (input: any) => {
  if (!validKind(input?.kind)) return { complete: false, reason: 'invalid-kind' };
  const [archives, coordination] = await Promise.all([
    listOwnerPreviewFeedbackArchives(input.actorId), listOwnerPreviewCoordination(input.actorId)
  ]) as [any, any];
  if (coordination.complete !== true || archives.some((record: any) => record.invalid)) return { complete: false, reason: 'storage-invalid' };
  const matchingArchives = archives.filter((record: any) => isSlot(record, input));
  const matchingLeases = coordination.records.filter((record: any) => record.coordinationKind === 'lease' && isSlot(record, input));
  if (matchingArchives.length > 1 || matchingLeases.length > 1 || (!matchingArchives.length && matchingLeases.length)) {
    return { complete: true, conflict: true, reason: 'duplicate-slot' };
  }
  return { complete: true, archive: matchingArchives[0] || null, lease: matchingLeases[0] || null };
};

const matchesActiveArchive = (archive: any, lease: any, raw: any) => Boolean(archive && lease
  && archive.runtimeId === getOwnerPreviewFeedbackArchiveRuntimeId()
  && archive.raw === raw && archive.archiveVersion === 2 && archive.id === lease.archiveId
  && archive.generation === lease.archiveGeneration && archive.snapshotSequence === lease.snapshotSequence);

export const prepareOwnerPreviewFeedbackWriter = async (input: any) => {
  if (!validKind(input?.kind)) return { ready: false, reason: 'invalid-kind' };
  const slot = await inspectOwnerPreviewFeedbackSlot(input);
  if (!slot.complete || slot.conflict) return { ready: false, reason: slot.reason || 'storage-invalid' };
  if (slot.archive || slot.lease) {
    const { archive, lease } = slot;
    if (!matchesActiveArchive(archive, lease, input.raw)) {
      return { ready: false, reason: 'legacy-or-conflicting-record' };
    }
    const resumed: any = await resumeOwnerPreviewFeedbackLeaseWithExactArchive({ ...input,
      snapshotSequence: archive.snapshotSequence }, archive, lease);
    return resumed.resumed ? { ready: true, lease: resumed.lease, archive: resumed.archive,
      snapshotSequence: archive.snapshotSequence } : { ready: false, reason: resumed.reason || 'writer-changed' };
  }
  const begun = await beginOwnerPreviewFeedbackCoordination(input);
  return begun.begun ? { ready: true, lease: begun.lease, archive: begun.archive,
    snapshotSequence: input.snapshotSequence } : { ready: false, reason: begun.reason || 'writer-conflict' };
};

export const claimOwnerPreviewFeedbackWriter = async (input: any) => {
  if (!validKind(input?.kind)) return { ready: false, reason: 'invalid-kind' };
  const slot = await inspectOwnerPreviewFeedbackSlot(input);
  if (!slot.complete || slot.conflict || !slot.archive || slot.archive.raw !== input.raw) {
    return { ready: false, reason: slot.reason || 'exact-record-not-found' };
  }
  const { archive, lease } = slot;
  if (lease && (lease.archiveId !== archive.id || lease.archiveGeneration !== archive.generation
      || lease.snapshotSequence !== archive.snapshotSequence)) return { ready: false, reason: 'lease-mismatch' };
  const snapshotSequence = archive.archiveVersion === 2 ? archive.snapshotSequence : input.snapshotSequence;
  const claimed = await claimOwnerPreviewFeedbackRecovery({ archive, raw: input.raw, lease, snapshotSequence });
  return claimed.claimed ? { ready: true, lease: claimed.lease, archive: claimed.archive, snapshotSequence }
    : { ready: false, reason: claimed.reason || 'claim-failed' };
};

export const persistOwnerPreviewFeedbackSnapshot = (input: any, lease: any) => {
  if (!validKind(input?.kind)) return Promise.reject(new Error('Invalid feedback kind.'));
  return queueOwnerPreviewFeedbackArchiveWithLease(input, lease);
};

export const isOwnerPreviewFeedbackLeaseCurrent = async (lease: any) => {
  if (!lease?.id || !lease.actorId || !lease.token || !validKind(lease.kind)) return false;
  const result = await listOwnerPreviewCoordination(lease.actorId);
  if (result.complete !== true) return false;
  const matches = result.records.filter((record: any) => record.coordinationKind === 'lease' && isSlot(record, lease));
  return matches.length === 1 && matches[0].id === lease.id && matches[0].token === lease.token
    && matches[0].generation === lease.generation && matches[0].runtimeId === lease.runtimeId;
};

export const subscribeOwnerPreviewFeedbackCoordination = (listener: any) =>
  subscribeOwnerPreviewCoordination((event: any) => listener(event?.detail?.actorId));
