import { createId } from '../id';

const SAFE_ID = /^[0-9A-Za-z_-]{1,128}$/;
const FORBIDDEN_IDS = new Set<string>(['__proto__', 'constructor', 'prototype']);

export const isValidTableLocalId = (value: unknown) => (
  typeof value === 'string' && SAFE_ID.test(value) && !FORBIDDEN_IDS.has(value)
);

/** Generate safe unique row or column IDs with one shared bounded policy. */
export const createUniqueTableLocalIds = (count: unknown, existingIds: unknown[] = [], createLocalId = createId) => {
  if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0 || typeof createLocalId !== 'function') {
    throw new TypeError('Table ID request is invalid.');
  }
  const used = new Set<unknown>(existingIds);
  const ids: string[] = [];
  for (let index = 0; index < count; index += 1) {
    let id = null;
    for (let attempt = 0; attempt < 128; attempt += 1) {
      const candidate = createLocalId();
      if (isValidTableLocalId(candidate) && !used.has(candidate)) {
        id = candidate;
        break;
      }
    }
    if (!id) throw new TypeError('Table ID generator did not return unique safe IDs.');
    used.add(id);
    ids.push(id);
  }
  return ids;
};
