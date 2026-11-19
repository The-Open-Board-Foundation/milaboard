// Fails when a string starting with /api/ appears in src/frontend.
// API paths are built by the functions in src/shared/api/routes.ts.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = 'src/frontend';
// Files, relative to ROOT, that may contain a raw API path.
const ALLOWED_FILES = new Set<string>([]);
const RAW_API_PATH = /['"`]\/api\//;
const bad: string[] = [];

function walk(dir: string) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) { walk(path); continue; }
    if (!/\.tsx?$/.test(name)) continue;
    if (ALLOWED_FILES.has(path.slice(ROOT.length + 1))) continue;
    readFileSync(path, 'utf8').split('\n').forEach((line, index) => {
      if (RAW_API_PATH.test(line)) bad.push(`${path}:${index + 1}: ${line.trim().slice(0, 120)}`);
    });
  }
}

walk(ROOT);
if (bad.length) {
  console.error(`Raw API paths found. Use a builder from src/shared/api/routes.ts.\n${bad.join('\n')}`);
  process.exit(1);
}
console.log('Route check passed.');
