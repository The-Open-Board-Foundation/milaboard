const MAX_REVISION_LINK_HOPS = 1024;

export const revisionLinksReach = (db: any, actorId: any, boardId: any, fromRevision: any, currentRevision: any) => {
  if (!Number.isSafeInteger(fromRevision) || fromRevision < 0
      || !Number.isSafeInteger(currentRevision) || currentRevision < 0) return false;
  let revision = fromRevision;
  const visited = new Set<any>();
  for (let hop = 0; revision !== currentRevision && hop < MAX_REVISION_LINK_HOPS; hop += 1) {
    if (visited.has(revision)) return false;
    visited.add(revision);
    const link = db.query(`SELECT to_revision FROM undo_revision_links
      WHERE actor_user_id = ? AND board_id = ? AND from_revision = ? LIMIT 1`)
      .get(actorId, boardId, revision);
    if (!Number.isSafeInteger(link?.to_revision) || link.to_revision <= revision) return false;
    revision = link.to_revision;
  }
  return revision === currentRevision;
};

export const recordUndoRevisionLinks = (db: any, actorId: any, links: any) => {
  const upsert = db.query(`INSERT INTO undo_revision_links
    (actor_user_id, board_id, from_revision, to_revision)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(actor_user_id, board_id, from_revision)
    DO UPDATE SET to_revision = excluded.to_revision, created_at = CURRENT_TIMESTAMP`);
  for (const { boardId, fromRevision, toRevision } of links) {
    if (typeof boardId !== 'string' || !boardId
        || !Number.isSafeInteger(fromRevision) || fromRevision < 0
        || !Number.isSafeInteger(toRevision) || toRevision <= fromRevision) {
      throw new Error('Invalid undo revision link.');
    }
    upsert.run(actorId, boardId, fromRevision, toRevision);
  }
};

export const syncedRevisionLinksReach = (db: any, actorId: any, groupId: any, fromRevision: any, currentRevision: any) => {
  if (!Number.isSafeInteger(fromRevision) || fromRevision < 0
      || !Number.isSafeInteger(currentRevision) || currentRevision < 0) return false;
  let revision = fromRevision;
  const visited = new Set<any>();
  for (let hop = 0; revision !== currentRevision && hop < MAX_REVISION_LINK_HOPS; hop += 1) {
    if (visited.has(revision)) return false;
    visited.add(revision);
    const link = db.query(`SELECT to_revision FROM synced_note_undo_revision_links
      WHERE actor_user_id = ? AND group_id = ? AND from_revision = ? LIMIT 1`)
      .get(actorId, groupId, revision);
    if (!Number.isSafeInteger(link?.to_revision) || link.to_revision <= revision) return false;
    revision = link.to_revision;
  }
  return revision === currentRevision;
};

export const recordSyncedRevisionLinks = (db: any, actorId: any, links: any) => {
  const upsert = db.query(`INSERT INTO synced_note_undo_revision_links
    (actor_user_id, group_id, from_revision, to_revision) VALUES (?, ?, ?, ?)
    ON CONFLICT(actor_user_id, group_id, from_revision)
    DO UPDATE SET to_revision = excluded.to_revision, created_at = CURRENT_TIMESTAMP`);
  for (const { groupId, fromRevision, toRevision } of links) {
    if (typeof groupId !== 'string' || !groupId
        || !Number.isSafeInteger(fromRevision) || fromRevision < 0
        || !Number.isSafeInteger(toRevision) || toRevision <= fromRevision) {
      throw new Error('Invalid synced note undo revision link.');
    }
    upsert.run(actorId, groupId, fromRevision, toRevision);
  }
};
