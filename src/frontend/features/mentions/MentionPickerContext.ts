import { createContext, useContext } from 'react';

export const MentionPickerContext = createContext<any>(null);

export function useMentionPickerContext() {
  return useContext(MentionPickerContext);
}
