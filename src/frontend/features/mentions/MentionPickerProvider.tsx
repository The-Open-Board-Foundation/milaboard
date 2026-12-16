import { MentionPickerContext } from './MentionPickerContext';

export function MentionPickerProvider({ value, children }: any) {
  return <MentionPickerContext.Provider value={value}>{children}</MentionPickerContext.Provider>;
}
