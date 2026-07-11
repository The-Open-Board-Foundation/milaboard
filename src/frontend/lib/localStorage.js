export const readLocalStorageState = (storage, key, defaults, migrate, legacyKey) => {
  let saved = storage.getItem(key);
  let claimedLegacyValue = false;

  // Existing installations used one global key. The first authenticated
  // account to load it claims that value; removing it prevents another
  // account on the same browser from inheriting the same settings later.
  if (saved === null && legacyKey) {
    saved = storage.getItem(legacyKey);
    claimedLegacyValue = saved !== null;
  }
  if (legacyKey) storage.removeItem(legacyKey);

  if (saved !== null) {
    try {
      const parsed = JSON.parse(saved);
      const value = migrate ? migrate(parsed) : parsed;
      if (claimedLegacyValue) storage.setItem(key, JSON.stringify(value));
      return value;
    } catch {
      // Corrupt entries fall through to defaults.
    }
  }

  return defaults;
};
