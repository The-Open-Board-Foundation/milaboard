// Runs as its own process, so copying a large database never blocks the app.
// Usage: bun snapshot-worker.ts DATABASE ADMIN_DATABASE FILES_DIR STAGING_DIR
// It writes a consistent copy of both databases and a link tree of the uploads
// into STAGING_DIR, checks the copy, and prints one JSON line.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Database } from 'bun:sqlite';

const [databasePath, adminPath, filesDir, staging] = process.argv.slice(2) as [string, string, string, string];

const done = (result: { ok: boolean; error?: string; attachments?: number; bytes?: number }) => {
  console.log(JSON.stringify(result));
  process.exit(result.ok ? 0 : 1);
};

try {
  if (!databasePath || !adminPath || !filesDir || !staging) throw new Error('Missing arguments.');
  const stagedDatabase = join(staging, 'milaboard.sqlite');
  const stagedAdmin = join(staging, 'admin.sqlite');
  const stagedFiles = join(staging, 'files');

  // 1. Database first. Files are linked afterward, so every row in the copy has its file.
  const source = new Database(databasePath, { readonly: true, strict: true });
  source.exec('PRAGMA busy_timeout = 30000;');
  const version = (source.query('PRAGMA user_version').get() as any).user_version;
  source.query('VACUUM INTO ?').run(stagedDatabase);
  source.close();

  if (existsSync(adminPath)) {
    const admin = new Database(adminPath, { readonly: true, strict: true });
    admin.exec('PRAGMA busy_timeout = 30000;');
    admin.query('VACUUM INTO ?').run(stagedAdmin);
    admin.close();
    // Remove secrets from the copy, then rewrite the file so no old pages keep them.
    const copy = new Database(stagedAdmin, { strict: true });
    copy.exec("PRAGMA secure_delete = ON; DELETE FROM settings WHERE key = 'backup_secret'; VACUUM;");
    copy.close();
  }

  // 2. Uploads. Files never change after they are written, so hard links give a
  // stable copy at once. If the folders are on different disks, copy instead.
  if (existsSync(filesDir)) {
    const linked = Bun.spawnSync(['cp', '-al', filesDir, stagedFiles]);
    if (linked.exitCode !== 0) {
      const copied = Bun.spawnSync(['cp', '-a', filesDir, stagedFiles]);
      if (copied.exitCode !== 0) throw new Error('Could not copy the upload files: ' + copied.stderr.toString().trim());
    }
  } else {
    mkdirSync(stagedFiles, { recursive: true });
  }

  // 3. Check the copy the same way a restore does, without reading file contents.
  const copy = new Database(stagedDatabase, { readonly: true, strict: true });
  const integrity = (copy.query('PRAGMA integrity_check').get() as any).integrity_check;
  if (integrity !== 'ok') throw new Error('The database copy failed the integrity check.');
  if (copy.query('PRAGMA foreign_key_check').get()) throw new Error('The database copy failed the foreign key check.');
  if ((copy.query('PRAGMA user_version').get() as any).user_version !== version) throw new Error('The database copy has a different schema version.');
  let attachments = 0;
  let bytes = 0;
  const hasTable = copy.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'attachments'").get();
  if (hasTable) {
    for (const row of copy.query('SELECT owner_user_id, blob_key, size_bytes FROM attachments').all() as any[]) {
      const owner = createHash('sha256').update(String(row.owner_user_id)).digest('hex');
      const path = join(stagedFiles, owner, row.blob_key);
      let size = -1;
      try { size = statSync(path).size; } catch { /* reported below */ }
      if (size !== row.size_bytes) throw new Error(`An upload file is missing or has the wrong size: ${owner}/${row.blob_key}.`);
      attachments++;
      bytes += size;
    }
  }
  copy.close();
  done({ ok: true, attachments, bytes });
} catch (error: any) {
  done({ ok: false, error: error?.message || 'Snapshot failed.' });
}
