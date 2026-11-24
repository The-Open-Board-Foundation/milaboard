/* global Bun, console, process */
import { existsSync } from 'node:fs';
import { StringDecoder } from 'node:string_decoder';
import { Database } from 'bun:sqlite';
import { validateCurrentDatabase } from '../src/backend/database/schema';

const args = process.argv.slice(2);
const dbIndex = args.indexOf('--db');
const emailIndex = args.indexOf('--email');
const dbPath = dbIndex >= 0 ? args[dbIndex + 1] : '';
const email = emailIndex >= 0 ? args[emailIndex + 1]?.trim().toLowerCase() : '';
if (!dbPath || !existsSync(dbPath) || !email) {
  console.error('Usage: bun scripts/reset-password.js --db PATH --email ADDRESS');
  process.exit(2);
}

const readSecret = async (label: any) => {
  process.stdout.write(label);
  const stdin = process.stdin;
  if (!stdin.isTTY) throw new Error('Password input requires a TTY.');
  const decoder = new StringDecoder('utf8');
  stdin.setRawMode(true);
  stdin.resume();
  let value = '';
  return new Promise((resolve, reject) => {
    const finish = () => { stdin.setRawMode(false); stdin.pause(); stdin.off('data', onData); stdin.off('end', onEnd); };
    const onEnd = () => { finish(); reject(new Error('Password input ended before Enter was pressed.')); };
    const onData = (chunk: Buffer) => {
      for (const code of decoder.write(chunk)) {
        if (code === '\u0003') { finish(); reject(new Error('Cancelled.')); return; }
        if (code === '\r' || code === '\n') {
          finish(); process.stdout.write('\n'); resolve(value); return;
        }
        if (code === '\u007f' || code === '\b') value = Array.from(value).slice(0, -1).join('');
        else if (code >= ' ') {
          if (value.length >= 128) { finish(); reject(new Error('Password must be 128 characters or fewer.')); return; }
          value += code;
        }
      }
    };
    stdin.on('data', onData);
    stdin.once('end', onEnd);
  });
};

let database: any = null;
try {
  database = new Database(dbPath, { strict: true, create: false });
  database.exec('PRAGMA busy_timeout = 5000;');
  validateCurrentDatabase(database);

  const password: any = await readSecret('New password: ');
  const confirm = await readSecret('Confirm password: ');
  if (password.length < 12 || password.length > 128) throw new Error('Password must be 12 to 128 characters.');
  if (password !== confirm) throw new Error('Passwords do not match.');

  const user = database.query('SELECT id, password_hash FROM users WHERE email = ? COLLATE NOCASE LIMIT 1').get(email);
  if (!user) throw new Error('Account not found.');
  if (await Bun.password.verify(password, user.password_hash)) throw new Error('New password must differ from the old password.');
  const hash = await Bun.password.hash(password, { algorithm: 'argon2id' });
  database.transaction(() => {
    database.query('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, user.id);
    database.query('DELETE FROM password_reset_tokens WHERE user_id = ?').run(user.id);
    database.query('DELETE FROM sessions WHERE user_id = ?').run(user.id);
    database.query('DELETE FROM account_security_locks WHERE user_id = ?').run(user.id);
  }).immediate();
  console.log('Password reset complete.');
} catch (error: any) {
  console.error(error.message || 'Password reset failed.');
  process.exitCode = 1;
} finally {
  database?.close();
}
