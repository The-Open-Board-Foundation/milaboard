import { Database } from 'bun:sqlite';
import { isAbsolute } from 'node:path';
import { planMigrations, runMigrations } from '../src/backend/database/migrations';
import { SCHEMA_VERSION } from '../src/backend/database/schema';

const args = process.argv.slice(2);
let apply = false;
let target = SCHEMA_VERSION;
let path: string | undefined;
let hasTarget = false;
for (let i = 0; i < args.length; i++) {
  const arg = args[i]!;
  if (arg === '--apply' && !apply) apply = true;
  else if (arg === '--to' && !hasTarget && /^\d+$/.test(args[i + 1] ?? '')) {
    hasTarget = true;
    target = Number(args[++i]);
  } else if (!arg.startsWith('-') && !path) path = arg;
  else throw new Error('Usage: bun scripts/upgrade-db.ts [--apply] [--to VERSION] /absolute/path/to/milaboard.sqlite');
}
if (!path || !isAbsolute(path)) throw new Error('Usage: bun scripts/upgrade-db.ts [--apply] [--to VERSION] /absolute/path/to/milaboard.sqlite');

const db = new Database(path, { readonly: !apply, readwrite: apply, create: false });
try {
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  const plan = planMigrations(db, target);
  console.log(plan.length ? plan.map(step => `Schema ${step.from} -> ${step.to}`).join('\n') : `Schema ${target} is current for this plan.`);
  if (apply) {
    runMigrations(db, target);
    console.log(`Upgrade to schema ${target} completed.`);
  } else console.log('Integrity checks passed. No changes were made.');
} finally {
  db.close();
}
