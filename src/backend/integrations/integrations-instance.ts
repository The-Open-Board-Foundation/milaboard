import { createIntegrationsStore } from './integrations-store';

let store: ReturnType<typeof createIntegrationsStore> | undefined;

export const integrationsStore = () => store ??= createIntegrationsStore();
