import type { CardType, SharedCardDefinition } from './types';

type CardModule = { default: SharedCardDefinition & { type: CardType } };

function serverModules(): CardModule[] {
  const { readdirSync } = process.getBuiltinModule('node:fs');
  const requireModule = process.getBuiltinModule('node:module').createRequire(import.meta.url);
  // Node needs a TypeScript resolver for extensionless imports in the domain modules.
  const load = process.versions.bun ? requireModule : requireModule('jiti').createJiti(import.meta.url);
  return readdirSync(new URL('.', import.meta.url)).sort()
    .filter(name => name.endsWith('.ts') && !name.endsWith('.d.ts') && name !== 'index.ts' && name !== 'types.ts')
    .map(name => load('./' + name));
}

const modules = (import.meta.env?.SSR as boolean | undefined) === false
  ? Object.values(import.meta.glob<CardModule>(['./*.ts', '!./index.ts', '!./types.ts', '!./*.d.ts'], { eager: true }))
  : serverModules();

export const sharedCards = modules.map(module => module.default)
  .sort((a, b) => a.order - b.order || (a.type < b.type ? -1 : a.type > b.type ? 1 : 0));

export const cardsByType = new Map<string, SharedCardDefinition>();
for (const card of sharedCards) {
  if (!card.type || !Number.isFinite(card.order) || cardsByType.has(card.type)) {
    throw new Error(`Invalid or duplicate shared card: ${card.type}.`);
  }
  cardsByType.set(card.type, card);
}
