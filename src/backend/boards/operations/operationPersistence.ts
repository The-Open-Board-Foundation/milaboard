import { db } from '../../database/connection';
import { containerMode } from '../container-mode';
import { currentUtcTimestamp } from '../../database/timestamp';
import { getRandomStoredBoardColorPalette } from '../../../shared/domain/boardDefaultColorPalette';
import { createSyncedNoteGroup, addSyncedNoteMember, updateSyncedNoteGroup, stripSyncedNoteProjection } from '../synced-notes.repository';
import { equal, content, cards } from './operationGraph';
import { itemSection } from '../../../shared/domain/itemSections';
import { collectAttachmentReferences } from '../../../shared/domain/attachmentReferences';
import { syncAttachmentReferences } from '../../files/attachment.service';
import { projectBoardSearchDocuments } from '../../search/search.repository';
import { recordUndoRevisionLinks } from '../history-revisions';

function persistTrashRecords(ctx: any) {
  const saveTrash = db.query(`INSERT INTO item_tombstones(
      board_id,item_id,deleted_revision,deleted_by,payload_json,trash_state,container_item_id,position,deletion_root_id,deleted_at
    ) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(board_id,item_id) DO UPDATE SET
      deleted_revision=excluded.deleted_revision,deleted_by=excluded.deleted_by,payload_json=excluded.payload_json,
      trash_state=excluded.trash_state,container_item_id=excluded.container_item_id,position=excluded.position,
      deletion_root_id=excluded.deletion_root_id,deleted_at=excluded.deleted_at`);
  for (const key of ctx.changedTrashRecords || []) {
    const record = ctx.desiredTrashRecords.get(key);
    if (!record) continue;
    saveTrash.run(record.board_id, record.item_id, record.deleted_revision || 0, record.deleted_by || ctx.actor,
      record.payload_json || null, record.trash_state, record.container_item_id || null,
      record.position || 0, record.deletion_root_id || record.item_id,
      record.deleted_at || new Date().toISOString());
  }
}

export function boardMetadataChanged(old: any, board: any) {
  return old.parentBoardId !== board.parentBoardId || old.title !== board.title || old.trashed_at !== board.trashed_at
        || containerMode(old) !== containerMode(board) || old.background_json !== board.background_json
        || old.default_color_palette_json !== board.default_color_palette_json
        || (old.is_template || 0) !== (board.is_template || 0);
}

function persistBoardMetadata(ctx: any) {
  const changedBoards = new Set<any>(ctx.touched);
  for (const boardId of ctx.trashFlagChangedBoards || []) changedBoards.add(boardId);
  for (const [boardId, board] of ctx.boards) {
    const old = ctx.beforeBoards.get(boardId);
    const parent = board.parentBoardId || null;
    if (!old) {
      const createdAt = currentUtcTimestamp();
      const paletteJson = board.default_color_palette_json === undefined
        ? getRandomStoredBoardColorPalette() : board.default_color_palette_json;
      board.created_at = createdAt;
      board.default_color_palette_json = paletteJson;
      db.query("INSERT INTO boards_v2(id,owner_user_id,parent_board_id,kind,title,container_mode,is_template,background_json,default_color_palette_json,created_at) VALUES(?,?,?,'board',?,?,?,?,?,?)")
        .run(boardId, ctx.owner, parent, board.title, containerMode(board), board.is_template || 0,
          board.background_json ?? null, paletteJson, createdAt);
      changedBoards.add(boardId);
    } else if (boardMetadataChanged(old, board)) {
      db.query('UPDATE boards_v2 SET parent_board_id=?, title=?, trashed_at=?, container_mode=?, is_template=?, background_json=?, default_color_palette_json=? WHERE id=?')
        .run(parent, board.title, board.trashed_at || null, containerMode(board), board.is_template || 0,
          board.background_json ?? null, board.default_color_palette_json ?? null, boardId);
      changedBoards.add(boardId);
    }
  }
  return changedBoards;
}

export function persistContext(ctx: any, beforeIndex: any) {
  for (const write of ctx.pendingSyncedWrites || []) {
    if (write.kind === 'create') createSyncedNoteGroup(write.groupId, write.ownerId, write.sharedData, write.itemType || 'note');
    else if (write.kind === 'member') addSyncedNoteMember(write.noteId, write.groupId);
    else if (write.kind === 'update') updateSyncedNoteGroup(write.groupId, write.sharedData, write.revision);
  }
  const changedBoards = persistBoardMetadata(ctx);
  persistTrashRecords(ctx);
  // Delete touched rows only after the final account graph passes validation.
  // Removing all touched rows first permits an atomic move across containers.
  for (const boardId of ctx.touched) db.query('DELETE FROM board_items_v2 WHERE board_id=?').run(boardId);
  const insert = db.query(`INSERT INTO board_items_v2(id,board_id,type,x,y,section,data,position,revision,updated_by)
    VALUES(?,?,?,?,?,?,?,?,?,?)`);
  for (const boardId of ctx.touched) {
    ctx.items.get(boardId).forEach((item: any, position: any) => {
      const previous = beforeIndex.get(item.id);
      const unchanged = previous && previous.boardId === boardId && !previous.containerId && equal(content(previous.item), content(item));
      const tombstone = db.query('SELECT MAX(deleted_revision) AS revision FROM item_tombstones WHERE item_id=?').get(item.id);
      item.revision = unchanged ? previous.revision : Math.max(previous?.revision || 0, tombstone?.revision || 0) + 1;
      const data = JSON.stringify(stripSyncedNoteProjection(item).data);
      insert.run(item.id, boardId, item.type, item.x, item.y, itemSection(item), data, position, item.revision, ctx.actor);
      if (!unchanged) {
        const fields = ['type', 'x', 'y', 'section', 'data'].filter(key => !previous || !equal(previous.item[key], item[key]));
        for (const card of cards(item)) fields.push(`data.cards.${card.id}`);
        for (const field of fields) db.query(`INSERT INTO field_versions(board_id,item_id,field_path,revision,updated_by)
          VALUES(?,?,?,?,?) ON CONFLICT(board_id,item_id,field_path) DO UPDATE SET revision=excluded.revision,updated_by=excluded.updated_by`)
          .run(boardId, item.id, field, item.revision, ctx.actor);
      }
    });
    const attachmentRefs = collectAttachmentReferences(ctx.items.get(boardId));
    syncAttachmentReferences(db, boardId, ctx.owner, attachmentRefs, ctx.items.get(boardId));
    projectBoardSearchDocuments(db, boardId, ctx.items.get(boardId));
  }
  for (const boardId of changedBoards) {
    db.query('UPDATE boards_v2 SET revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(boardId);
    ctx.boards.get(boardId).revision = (ctx.beforeBoards.get(boardId)?.revision || 0) + 1;
  }
  if (ctx.restoreSourceRevisions) {
    recordUndoRevisionLinks(db, ctx.actor, Object.entries<any>(ctx.restoreSourceRevisions).map(([boardId, fromRevision]) => ({
      boardId,
      fromRevision,
      toRevision: ctx.boards.get(boardId)?.revision
    })));
  }
  return changedBoards;
}
