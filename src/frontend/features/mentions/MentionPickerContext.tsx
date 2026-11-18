import { createContext, useContext } from 'react';

const MentionPickerContext = createContext(null);

export function MentionPickerProvider({ value, children }) {
  return <MentionPickerContext.Provider value={value}>{children}</MentionPickerContext.Provider>;
}

export function useMentionPickerContext() {
  return useContext(MentionPickerContext);
}
