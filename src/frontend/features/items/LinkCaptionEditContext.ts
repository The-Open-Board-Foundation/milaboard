import { createContext, useContext } from 'react';

export const LinkCaptionEditContext = createContext<any>(null);
const emptyContext = {
  request: null as any,
  setContext: () => {},
  getCurrentContext: () => ({ scopeKey: '', selectionKey: '' }),
  setTitleEditing: () => {},
  isTitleEditing: () => false,
  requestEdit: (): any => null,
  acknowledge: () => {}
};

export function useLinkCaptionEdit() {
  return useContext(LinkCaptionEditContext) || emptyContext;
}
