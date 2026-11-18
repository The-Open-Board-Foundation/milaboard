import { describe, expect, test } from 'bun:test';
import { createSaveQueue } from './createSaveQueue';

describe('createSaveQueue', () => {
  test('coalesces snapshots by board and serializes saves', async () => {
    const saved: any[] = [];
    const queue = createSaveQueue({ save: async (key: any, value: any) => saved.push([key, value]) });
    queue.enqueue('home', [1]);
    queue.enqueue('home', [2]);
    queue.enqueue('other', [3]);
    await queue.drain();
    expect(saved).toEqual([['home', [2]], ['other', [3]]]);
  });
});
