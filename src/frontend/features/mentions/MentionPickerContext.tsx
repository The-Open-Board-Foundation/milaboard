import { createContext, useContext } from 'react';

const MentionPickerContext = createContext<any>(null);

export function MentionPickerProvider({ value, children }: any) {
  return <MentionPickerContext.Provider value={value}>{children}</MentionPickerContext.Provider>;
}

export function useMentionPickerContext() {
  return useContext(MentionPickerContext);
}
