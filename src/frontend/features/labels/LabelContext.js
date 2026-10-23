import { createContext, useContext } from 'react';

/** @type {import('react').Context<{labels: any[], canEdit: boolean, renameLabel?: (label: any, name: string) => Promise<boolean>|boolean}>} */
export const LinkLabelContext = createContext({ labels: [], canEdit: false });
export const useLinkLabelContext = () => useContext(LinkLabelContext);
