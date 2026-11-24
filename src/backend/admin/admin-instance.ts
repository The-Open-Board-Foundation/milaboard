import { createAdminStore } from './admin-store';

type AdminStore = ReturnType<typeof createAdminStore>;

let defaultStore: AdminStore | undefined;
let testStore: AdminStore | undefined;

const activeStore = () => testStore || (defaultStore ??= createAdminStore());

export const setTestAdminStore = (store?: AdminStore) => { testStore = store; };

export const adminStore = new Proxy({} as AdminStore, {
  get(_target, property) {
    const store = activeStore();
    const value = (store as any)[property];
    return typeof value === 'function' ? value.bind(store) : value;
  }
});
