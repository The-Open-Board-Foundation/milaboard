import { LinkLabelContext } from './LabelContext.js';

export default function LinkLabelProvider({ value, children }) {
  return <LinkLabelContext.Provider value={value || { labels: [], canEdit: false }}>
    {children}
  </LinkLabelContext.Provider>;
}
