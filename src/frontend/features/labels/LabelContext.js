import { createContext, useContext } from 'react';

/** @type {import('react').Context<{labels: any[], canEdit: boolean, renameLabel?: (label: any, name: string) => Promise<boolean>|boolean, searchContext?: {labelId?: string, query?: string}|null}>} */
export const LinkLabelContext = createContext({ labels: [], canEdit: false, searchContext: null });
export const useLinkLabelContext = () => useContext(LinkLabelContext);
