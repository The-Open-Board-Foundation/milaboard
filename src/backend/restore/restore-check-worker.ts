// Runs as its own process. Checks a backup archive and extracts it into a staging folder.
// Usage: bun restore-check-worker.ts ARCHIVE STAGING_DIR EXPECTED_SCHEMA_VERSION
// Prints one JSON line. It applies the same rules as scripts/container-archive.py.
import { createHash } from 'node:crypto';
import { closeSync, existsSync, lstatSync, mkdirSync, openSync, readSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { Database } from 'bun:sqlite';

const [archive, staging, expectedText] = process.argv.slice(2) as [string, string, string];
const expected = Number(expectedText);

const done = (result: { ok: boolean; error?: string; attachments?: number }) => {
  console.log(JSON.stringify(result));
  process.exit(result.ok ? 0 : 1);
};
const fail = (message: string): never => { throw new Error(message); };
const safeBlobName = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f-]{36}$/.test(value);

try {
  if (!archive || !staging || !Number.isInteger(expected)) fail('Missing arguments.');

  // 1. Look at every entry before extracting anything.
  const names = Bun.spawnSync(['tar', '-tzf', archive]);
  if (names.exitCode !== 0) fail('The archive could not be read. It may be damaged.');
  const verbose = Bun.spawnSync(['tar', '-tvzf', archive]);
  if (verbose.exitCode !== 0) fail('The archive could not be read. It may be damaged.');
  const seen = new Set<string>();
  for (const name of names.stdout.toString().split('\n').filter(Boolean)) {
    const parts = name.split('/').filter(part => part !== '' && part !== '.');
    if (name.startsWith('/') || parts.includes('..')) fail(`The archive has an unsafe path: ${name}`);
    if (seen.has(name)) fail(`The archive has a duplicate entry: ${name}`);
    seen.add(name);
  }
  for (const line of verbose.stdout.toString().split('\n').filter(Boolean)) {
    if (line[0] !== '-' && line[0] !== 'd') fail('The archive has an entry that is not a plain file or folder.');
  }

  // 2. Extract. Ownership and permissions in the archive are ignored.
  mkdirSync(staging, { recursive: true, mode: 0o700 });
  const extracted = Bun.spawnSync(['tar', '-xzf', archive, '-C', staging, '--no-same-owner', '--no-same-permissions']);
  if (extracted.exitCode !== 0) fail('The archive could not be extracted: ' + extracted.stderr.toString().trim().slice(0, 150));

  const databasePath = join(staging, 'milaboard.sqlite');
  const filesPath = join(staging, 'files');
  if (!existsSync(databasePath) || !existsSync(filesPath) || !lstatSync(filesPath).isDirectory()) {
    fail('The backup must contain milaboard.sqlite and the files folder.');
  }

  // 3. Database. A copy made by the manual script may carry a write-ahead log. Merge it first.
  const database = new Database(databasePath, { strict: true });
  database.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  if ((database.query('PRAGMA integrity_check').get() as any).integrity_check !== 'ok') fail('The database in the backup failed the integrity check.');
  if (database.query('PRAGMA foreign_key_check').get()) fail('The database in the backup failed the foreign key check.');
  const version = (database.query('PRAGMA user_version').get() as any).user_version;
  if (version !== expected) {
    fail(`This backup uses database schema ${version}, but this app needs schema ${expected}. Restore it with a matching app version, then upgrade (see docs/upgrading.md).`);
  }

  // 4. Every uploaded file: exists, plain file, right size, right SHA-256.
  let attachments = 0;
  const hasTable = database.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'attachments'").get();
  if (hasTable) {
    const buffer = Buffer.alloc(1024 * 1024);
    for (const row of database.query('SELECT owner_user_id, blob_key, size_bytes, sha256 FROM attachments').all() as any[]) {
      const owner = createHash('sha256').update(String(row.owner_user_id)).digest('hex');
      if (!safeBlobName(row.blob_key)) fail('The backup has an invalid upload file name.');
      const path = join(filesPath, owner, row.blob_key);
      let stat;
      try { stat = lstatSync(path); } catch { stat = null; }
      if (!stat || !stat.isFile()) fail(`An upload file is missing: ${owner}/${row.blob_key}`);
      if (stat!.size !== row.size_bytes) fail(`An upload file has the wrong size: ${owner}/${row.blob_key}`);
      const hash = createHash('sha256');
      const fd = openSync(path, 'r');
      try {
        for (let read = readSync(fd, buffer, 0, buffer.length, null); read > 0; read = readSync(fd, buffer, 0, buffer.length, null)) hash.update(buffer.subarray(0, read));
      } finally { closeSync(fd); }
      if (hash.digest('hex') !== row.sha256) fail(`An upload file has a different SHA-256 than recorded: ${owner}/${row.blob_key}`);
      attachments++;
    }
  }
  database.close();

  // Panel settings stay as they are. Leftover log files from the archive are not used.
  for (const leftover of ['admin.sqlite', 'admin.sqlite-wal', 'admin.sqlite-shm', 'milaboard.sqlite-wal', 'milaboard.sqlite-shm']) {
    rmSync(join(staging, leftover), { force: true });
  }
  done({ ok: true, attachments });
} catch (error: any) {
  rmSync(staging, { recursive: true, force: true });
  done({ ok: false, error: error?.message || 'The archive check failed.' });
}
