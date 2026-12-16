import { useState } from 'react';

export const CARDS_PER_BLOCK = 128;
const EMPTY_BLOCKS = new Map<string, number>();
const EMPTY_ITEMS: readonly { id: string }[] = [];

export function useCanvasLayoutBlocks(scope: unknown, enabled: boolean, items: readonly { id: string }[]) {
  const source = enabled ? items : EMPTY_ITEMS;
  const [previous, setPrevious] = useState<{
    scope: unknown;
    source: typeof source;
    blocks: Map<string, number>;
    nextKey: number;
  }>();

  if (previous?.scope === scope && previous?.source === source) return previous.blocks;
  const oldBlocks = previous?.scope === scope ? previous?.blocks ?? EMPTY_BLOCKS : EMPTY_BLOCKS;
  let nextKey = previous?.nextKey ?? 0;
  const blocks = new Map<string, number>();
  const used = new Set<number>();
  const nextExisting = new Map<string, number>();
  let following: number | undefined;
  for (let index = source.length - 1; index >= 0; index--) {
    const { id } = source[index];
    if (following !== undefined) nextExisting.set(id, following);
    following = oldBlocks.get(id) ?? following;
  }

  let block: number | undefined;
  let count = 0;
  for (const { id } of source) {
    const existing = oldBlocks.get(id);
    let next = existing;
    if (block !== undefined && (nextExisting.get(id) === block || (next === undefined && count < CARDS_PER_BLOCK))) {
      // Keep inserts and items moved between two members in the surrounding block.
      next = block;
    }
    if (next === undefined || (next !== block && used.has(next))) next = nextKey++;
    if (next !== block) {
      block = next;
      count = 0;
      used.add(block);
    }
    blocks.set(id, next);
    count++;
  }

  setPrevious({ scope, source, blocks, nextKey });
  return blocks;
}
