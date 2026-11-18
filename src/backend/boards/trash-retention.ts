import { db } from '../database/connection';
import { purgeExpiredTrash } from './trash-purge.service';

export const startTrashRetention: any = () => {
  let stopped = false;
  let timer: any;
  const schedule = (work: any, delay: any) => {
    timer = setTimeout(work, delay);
    timer.unref?.();
  };
  const sweep = () => {
    if (stopped) return;
    const now = Date.now();
    // A three-month interval is at least 89 days. This indexed prefilter can
    // include newer rows; the calendar calculation checks exact expiry later.
    const before = new Date(now - 88 * 86400000).toISOString().slice(0, 10);
    const owners = db.query(`SELECT DISTINCT b.owner_user_id FROM item_tombstones t
      JOIN boards_v2 b ON b.id=t.board_id WHERE t.trash_state='active'
      AND (t.deletion_root_id IS NULL OR t.deletion_root_id=t.item_id) AND t.deleted_at < ?`).all(before);
    let position = 0;
    const next = () => {
      if (stopped) return;
      if (position >= owners.length) { schedule(sweep, 60 * 60 * 1000); return; }
      const owner = owners[position++];
      try { purgeExpiredTrash(owner.owner_user_id, now); }
      catch { console.warn('Trash retention skipped an account with inconsistent saved data.'); }
      // Yield between accounts so maintenance does not hold the event loop for
      // a whole installation. Each account remains one atomic transaction.
      schedule(next, 25);
    };
    next();
  };
  schedule(sweep, 60 * 1000);
  return () => { stopped = true; clearTimeout(timer); };
};
