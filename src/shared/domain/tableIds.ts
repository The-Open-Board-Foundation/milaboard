import { createId } from '../id';

const SAFE_ID = /^[0-9A-Za-z_-]{1,128}$/;
const FORBIDDEN_IDS = new Set<any>(['__proto__', 'constructor', 'prototype']);

export const isValidTableLocalId = (value: any) => (
  typeof value === 'string' && SAFE_ID.test(value) && !FORBIDDEN_IDS.has(value)
);

/** Generate safe unique row or column IDs with one shared bounded policy. */
export const createUniqueTableLocalIds = (count: any, existingIds: any[] = [], createLocalId = createId) => {
  if (!Number.isSafeInteger(count) || count < 0 || typeof createLocalId !== 'function') {
    throw new TypeError('Table ID request is invalid.');
  }
  const used = new Set<any>(existingIds);
  const ids: any[] = [];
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
