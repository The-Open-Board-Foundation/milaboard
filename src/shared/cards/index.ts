import type { GeometryAttachments, GeometryData, CardType, SharedCardDefinition } from './types';

type CardModule = { default: SharedCardDefinition & { type: CardType } };

function serverModules(): CardModule[] {
  const { readdirSync, existsSync } = process.getBuiltinModule('node:fs');
  const requireModule = process.getBuiltinModule('node:module').createRequire(import.meta.url);
  // Node needs a TypeScript resolver for extensionless imports in the domain modules.
  const load = process.versions.bun ? requireModule : requireModule('jiti').createJiti(import.meta.url);
  const { join } = process.getBuiltinModule('node:path');
  const root = join(import.meta.dirname, '../../cards');
  return readdirSync(root, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && existsSync(join(root, entry.name, 'shared.ts')))
    .map(entry => load(join(root, entry.name, 'shared.ts')));
}

const modules = (import.meta.env?.SSR as boolean | undefined) === false
  ? Object.values(import.meta.glob<CardModule>('../../cards/*/shared.ts', { eager: true }))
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

export function getCardSurface(card: { type?: string; data?: GeometryData }, attachments?: GeometryAttachments | Map<string, { mimeType?: unknown }>) {
  const surface = cardsByType.get(card.type ?? '')?.surface;
  if (typeof surface !== 'function') return surface;
  return surface(card.data ?? {}, attachments instanceof Map ? Object.fromEntries(attachments) : attachments);
}
