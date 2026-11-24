import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const dockerignore = readFileSync('.dockerignore', 'utf8');
const dockerfile = readFileSync('Dockerfile', 'utf8');
const containerScripts = readdirSync('scripts').filter((name) => name.startsWith('container-') && name.endsWith('.sh'));
const referencedScripts = new Set<string>();

for (const name of containerScripts) {
  const contents = readFileSync(join('scripts', name), 'utf8');
  for (const match of contents.matchAll(/(?:^|[\s"'])scripts\/([\w.-]+\.ts)(?=$|[\s"'])/gm)) {
    referencedScripts.add(match[1]!);
  }
}

const errors: string[] = [];
if (!containerScripts.includes('container-upgrade.sh') || !referencedScripts.has('upgrade-db.ts')) {
  errors.push('The unified container upgrade must include scripts/upgrade-db.ts');
}
if (containerScripts.some(name => name.startsWith('container-upgrade-'))) {
  errors.push('Obsolete container upgrade scripts remain');
}
for (const name of [...referencedScripts].sort()) {
  if (!dockerignore.split(/\r?\n/).includes(`!scripts/${name}`)) {
    errors.push(`.dockerignore does not allow scripts/${name}`);
  }
  if (!dockerfile.split(/\r?\n/).includes(`COPY --from=build --chown=bun:bun /app/scripts/${name} ./scripts/${name}`)) {
    errors.push(`Dockerfile does not copy scripts/${name} into the runtime image`);
  }
}

if (errors.length) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
} else {
  console.log(`Docker script checks passed (${referencedScripts.size} scripts).`);
}
