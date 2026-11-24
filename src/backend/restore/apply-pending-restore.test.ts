import { expect, test } from 'bun:test';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('invalid pending restores do not remove unrelated directories or crash startup', () => {
  const root = mkdtempSync(join(tmpdir(), 'milaboard-restore-test-'));
  const data = join(root, 'data');
  const sibling = join(root, 'sibling');
  mkdirSync(data);
  mkdirSync(sibling);
  writeFileSync(join(sibling, 'keep'), 'safe');
  try {
    for (const pending of [null, '', { stagingDir: sibling }]) {
      writeFileSync(join(data, '.restore-pending.json'), JSON.stringify(pending));
      const result = Bun.spawnSync([process.execPath, '-e', `import { applyPendingRestore } from ${JSON.stringify(join(import.meta.dir, 'apply-pending-restore.ts'))}; applyPendingRestore();`], {
        env: { ...process.env, MILABOARD_DATABASE_PATH: join(data, 'milaboard.sqlite') }, stdout: 'pipe', stderr: 'pipe'
      });
      expect(result.exitCode).toBe(0);
      expect(existsSync(join(data, '.restore-pending.json'))).toBe(false);
      expect(JSON.parse(readFileSync(join(data, '.restore-result.json'), 'utf8')).ok).toBe(false);
      expect(readFileSync(join(sibling, 'keep'), 'utf8')).toBe('safe');
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
