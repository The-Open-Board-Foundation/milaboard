export const initializeTrashIndexes = (database: any) => {
  database.exec(`CREATE INDEX IF NOT EXISTS item_tombstones_personal_trash_page
    ON item_tombstones(deleted_by, deleted_at DESC, board_id DESC, item_id DESC)
    WHERE trash_state = 'active' AND (deletion_root_id IS NULL OR deletion_root_id = item_id);`);
  database.exec(`CREATE INDEX IF NOT EXISTS item_tombstones_expiry
    ON item_tombstones(deleted_at, board_id, item_id)
    WHERE trash_state = 'active' AND (deletion_root_id IS NULL OR deletion_root_id = item_id);`);
};
