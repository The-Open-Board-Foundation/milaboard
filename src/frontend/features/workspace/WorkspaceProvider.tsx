import { type ReactNode } from 'react';
import { type WorkspaceActions, type WorkspaceStore, ActionsContext, StoreContext } from './WorkspaceContext';

export function WorkspaceProvider({ actions, store, children }: { actions: WorkspaceActions; store: WorkspaceStore; children: ReactNode }) {
  return <ActionsContext.Provider value={actions}><StoreContext.Provider value={store}>{children}</StoreContext.Provider></ActionsContext.Provider>;
}
