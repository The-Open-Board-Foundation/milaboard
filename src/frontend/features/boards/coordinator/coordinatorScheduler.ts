import type { CoordinatorRuntime, CoordinatorStore } from './coordinatorTypes';

export function createCoordinatorScheduler(
  runtime: CoordinatorRuntime,
  getStore: () => CoordinatorStore
) {
  const { state, actor, storageReadable, recoveryInvalid, interactionTokens } = runtime;

  const schedule = () => {
    clearTimeout(state.timer);
    if (state.active && actor && storageReadable && !recoveryInvalid && !state.recovering && interactionTokens.size === 0 && state.status !== 'conflict') state.timer = setTimeout(() => getStore().flush(), Math.max(350, state.retryAt - Date.now()));
  };

  return {
    schedule
  };
}

export type CoordinatorScheduler = ReturnType<typeof createCoordinatorScheduler>;
