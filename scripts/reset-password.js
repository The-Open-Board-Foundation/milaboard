/* global Bun, console, process */
import { existsSync } from 'node:fs';
import { Database } from 'bun:sqlite';
import { SCHEMA, ensureMigrationControls } from '../src/backend/database/schema.js';

const args = process.argv.slice(2);
const dbIndex = args.indexOf('--db');
const emailIndex = args.indexOf('--email');
const dbPath = dbIndex >= 0 ? args[dbIndex + 1] : '';
const email = emailIndex >= 0 ? args[emailIndex + 1]?.trim().toLowerCase() : '';
if (!dbPath || !existsSync(dbPath) || !email) {
  console.error('Usage: bun scripts/reset-password.js --db PATH --email ADDRESS');
  process.exit(2);
}

const readSecret = async (label) => {
  process.stdout.write(label);
  const stdin = process.stdin;
  if (!stdin.isTTY) throw new Error('Password input requires a TTY.');
  stdin.setRawMode(true);
  stdin.resume();
  let value = '';
  return new Promise((resolve, reject) => {
    const onData = (chunk) => {
      for (const code of chunk.toString()) {
        if (code === '\u0003') { stdin.setRawMode(false); stdin.pause(); stdin.off('data', onData); reject(new Error('Cancelled.')); return; }
        if (code === '\r' || code === '\n') {
          stdin.setRawMode(false); stdin.pause(); process.stdout.write('\n'); stdin.off('data', onData); resolve(value); return;
        }
        if (code === '\u007f') value = value.slice(0, -1);
        else if (code >= ' ') {
          if (value.length >= 128) { stdin.setRawMode(false); stdin.pause(); stdin.off('data', onData); reject(new Error('Password must be 128 characters or fewer.')); return; }
          value += code;
        }
      }
    };
    stdin.on('data', onData);
  });
};

try {
  const password = await readSecret('New password: ');
  const confirm = await readSecret('Confirm password: ');
  if (password.length < 12 || password.length > 128) throw new Error('Password must be 12 to 128 characters.');
  if (password !== confirm) throw new Error('Passwords do not match.');

  const db = new Database(dbPath, { strict: true, create: false });
  db.exec(SCHEMA);
  ensureMigrationControls(db);
  const user = db.query('SELECT id, password_hash FROM users WHERE email = ? COLLATE NOCASE LIMIT 1').get(email);
  if (!user) throw new Error('Account not found.');
  if (await Bun.password.verify(password, user.password_hash)) throw new Error('New password must differ from the old password.');
  const hash = await Bun.password.hash(password, { algorithm: 'argon2id' });
  db.transaction(() => {
    db.query('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, user.id);
    db.query('DELETE FROM sessions WHERE user_id = ?').run(user.id);
    db.query('DELETE FROM account_security_locks WHERE user_id = ?').run(user.id);
  }).immediate();
  db.close();
  console.log('Password reset complete.');
} catch (error) {
  console.error(error.message || 'Password reset failed.');
  process.exit(1);
}
