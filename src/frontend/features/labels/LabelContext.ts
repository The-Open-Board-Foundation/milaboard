import { createContext, useContext } from 'react';


export const LinkLabelContext = createContext<any>({ labels: [], canEdit: false, searchContext: null, colorPreview: null });
export const useLinkLabelContext = () => useContext(LinkLabelContext);
