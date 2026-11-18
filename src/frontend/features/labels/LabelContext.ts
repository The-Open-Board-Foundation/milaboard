import { createContext, useContext } from 'react';

/** @type {import('react').Context<{labels: any[], canEdit: boolean, renameLabel?: (label: any, name: string) => Promise<boolean>|boolean, searchContext?: {labelId?: string, query?: string, itemId?: string|null}|null, canvasSearchFormulaValues?: Record<string, {data: any, values: Record<string, Record<string, {value?: unknown, error?: string}>>}>, previewScopeKey?: string, colorPreview?: {token: object, scopeKey: string, labelId: string, color: string}|null, createColorPreviewToken?: (labelId: string) => object, updateColorPreview?: (token: object, color: string) => void, clearColorPreview?: (token: object) => void, getLabelColor?: (label: any) => string}>} */
export const LinkLabelContext = createContext({ labels: [], canEdit: false, searchContext: null, colorPreview: null });
export const useLinkLabelContext = () => useContext(LinkLabelContext);
