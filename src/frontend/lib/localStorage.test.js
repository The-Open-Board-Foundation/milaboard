import { describe, expect, test } from 'bun:test';
import { readLocalStorageState } from './localStorage.js';

const createStorage = (entries = {}) => {
  const values = new Map(Object.entries(entries));
  return {
    getItem: (key) => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key)
  };
};

describe('readLocalStorageState', () => {
  test('keeps account-scoped values isolated', () => {
    const storage = createStorage({
      'user_settings:alice': JSON.stringify({ name: 'Alice' }),
      'user_settings:bob': JSON.stringify({ name: 'Bob' })
    });

    expect(readLocalStorageState(storage, 'user_settings:alice', {})).toEqual({ name: 'Alice' });
    expect(readLocalStorageState(storage, 'user_settings:bob', {})).toEqual({ name: 'Bob' });
  });

  test('moves a legacy global value to only the first account', () => {
    const storage = createStorage({ user_settings: JSON.stringify({ name: 'Existing user' }) });

    expect(readLocalStorageState(storage, 'user_settings:alice', {}, undefined, 'user_settings'))
      .toEqual({ name: 'Existing user' });
    expect(storage.getItem('user_settings')).toBeNull();
    expect(JSON.parse(storage.getItem('user_settings:alice'))).toEqual({ name: 'Existing user' });
    expect(readLocalStorageState(storage, 'user_settings:bob', {}, undefined, 'user_settings')).toEqual({});
  });

  test('discards a leftover global value when the account already has settings', () => {
    const storage = createStorage({
      user_settings: JSON.stringify({ name: 'Leaked legacy value' }),
      'user_settings:alice': JSON.stringify({ name: 'Alice' })
    });

    expect(readLocalStorageState(storage, 'user_settings:alice', {}, undefined, 'user_settings'))
      .toEqual({ name: 'Alice' });
    expect(storage.getItem('user_settings')).toBeNull();
  });
});
