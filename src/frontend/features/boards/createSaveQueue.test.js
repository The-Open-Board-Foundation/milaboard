import { describe, expect, test } from 'bun:test';
import { createSaveQueue } from './createSaveQueue.js';

describe('createSaveQueue', () => {
  test('coalesces snapshots by board and serializes saves', async () => {
    const saved = [];
    const queue = createSaveQueue({ save: async (key, value) => saved.push([key, value]) });
    queue.enqueue('home', [1]);
    queue.enqueue('home', [2]);
    queue.enqueue('other', [3]);
    await queue.drain();
    expect(saved).toEqual([['home', [2]], ['other', [3]]]);
  });
});
