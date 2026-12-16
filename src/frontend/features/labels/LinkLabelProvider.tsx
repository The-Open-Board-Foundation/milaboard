import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { LinkLabelContext } from './LabelContext';

export default function LinkLabelProvider({ value, children }: any) {
  const [storedColorPreview, setStoredColorPreview] = useState<any>(null);
  const valueRef = useRef(value);
  const tokenSequenceRef = useRef(0);
  useLayoutEffect(() => { valueRef.current = value; }, [value]);
  const createColorPreviewToken = useCallback((labelId: any) => ({
    id: ++tokenSequenceRef.current,
    scopeKey: valueRef.current?.previewScopeKey || '',
    labelId
  }), []);
  const updateColorPreview = useCallback((token: any, color: any) => {
    const current = valueRef.current;
    if (!token || !/^#[\da-f]{6}$/i.test(String(color || '')) || !current?.canEdit
        || token.scopeKey !== (current.previewScopeKey || '')
        || !current.labels?.some((label: any) => label.id === token.labelId && label.readOnly !== true)) return;
    setStoredColorPreview({ token, scopeKey: token.scopeKey, labelId: token.labelId, color: color.toLowerCase() });
  }, []);
  const clearColorPreview = useCallback((token: any) => {
    if (!token) return;
    setStoredColorPreview((current: any) => current?.token === token ? null : current);
  }, []);
  const currentLabels = Array.isArray(value?.labels) ? value.labels : [];
  const colorPreview: any = storedColorPreview
    && storedColorPreview.scopeKey === (value?.previewScopeKey || '')
    && value?.canEdit
    && currentLabels.some((label: any) => label.id === storedColorPreview.labelId && label.readOnly !== true)
    ? storedColorPreview
    : null;
  const getLabelColor = useCallback((label: any) => colorPreview?.labelId === label?.id
    ? colorPreview.color
    : label?.color, [colorPreview]);
  const contextValue = useMemo(() => ({
    ...(value || { labels: [], canEdit: false }),
    colorPreview,
    createColorPreviewToken,
    updateColorPreview,
    clearColorPreview,
    getLabelColor
  }), [clearColorPreview, colorPreview, createColorPreviewToken, getLabelColor, updateColorPreview, value]);
  return <LinkLabelContext.Provider value={contextValue}>
    {children}
  </LinkLabelContext.Provider>;
}
