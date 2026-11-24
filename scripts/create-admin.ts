import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { createInterface } from 'node:readline/promises';
import { Database } from 'bun:sqlite';
import { validateCurrentDatabase } from '../src/backend/database/schema';
import { insertAccountInto } from '../src/backend/auth/account-insert';
import { createAdminStore } from '../src/backend/admin/admin-store';
import { validateEmail, validateFirstName } from '../src/backend/validation';

const args = process.argv.slice(2);
const valueOf = (flag: string) => { const index = args.indexOf(flag); return index >= 0 ? args[index + 1] || '' : ''; };
const dbPath = valueOf('--db');
const email = valueOf('--email').trim().toLowerCase();
if (!dbPath || !existsSync(dbPath) || !email) {
  console.error('Usage: bun scripts/create-admin.ts --db PATH --email ADDRESS');
  process.exit(2);
}

const lineReader = createInterface({ input: process.stdin, output: process.stdout });
const readLine = (label: string) => lineReader.question(label).then((value) => value.trim());

const readSecret = async (label: string): Promise<string> => {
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
        if (code === '\r' || code === '\n') { finish(); process.stdout.write('\n'); resolve(value); return; }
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
  const emailError = validateEmail(email);
  if (emailError) throw new Error(emailError);
  database = new Database(dbPath, { strict: true, create: false });
  database.exec('PRAGMA busy_timeout = 5000;');
  validateCurrentDatabase(database);
  // The admin settings file sits next to the main database.
  const adminStore = createAdminStore(join(dirname(dbPath), 'admin.sqlite'));

  const existing = database.query('SELECT id FROM users WHERE email = ? COLLATE NOCASE LIMIT 1').get(email);
  if (existing) {
    adminStore.grantAdmin(existing.id, 'cli');
    adminStore.audit({ actor: 'cli', action: 'admin.grant', target: email, detail: 'existing account' });
    console.log(`${email} is now an admin. The password was not changed.`);
  } else {
    const firstName = await readLine('First name: ');
    const firstNameError = validateFirstName(firstName);
    if (firstNameError) throw new Error(firstNameError);
    const lastName = await readLine('Last name (optional): ');
    lineReader.close();
    if (lastName.length > 50) throw new Error('Last name must be 50 characters or fewer.');
    const password = await readSecret('Password: ');
    const confirm = await readSecret('Confirm password: ');
    if (password.length < 12 || password.length > 128) throw new Error('Password must be 12 to 128 characters.');
    if (password !== confirm) throw new Error('Passwords do not match.');
    const passwordHash = await Bun.password.hash(password, { algorithm: 'argon2id' });
    const created = database.transaction(() => insertAccountInto(database, { email, firstName, lastName, passwordHash })).immediate();
    adminStore.grantAdmin(created.userId, 'cli');
    adminStore.audit({ actor: 'cli', action: 'user.create', target: email, detail: 'admin account' });
    adminStore.audit({ actor: 'cli', action: 'admin.grant', target: email });
    console.log(`Admin account created for ${email}.`);
  }
} catch (error: any) {
  console.error(error.message || 'Could not create the admin account.');
  process.exitCode = 1;
} finally {
  lineReader.close();
  database?.close();
}
