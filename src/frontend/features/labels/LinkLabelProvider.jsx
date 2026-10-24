import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { LinkLabelContext } from './LabelContext.js';

export default function LinkLabelProvider({ value, children }) {
  const [storedColorPreview, setStoredColorPreview] = useState(null);
  const valueRef = useRef(value);
  const tokenSequenceRef = useRef(0);
  useLayoutEffect(() => { valueRef.current = value; }, [value]);
  const createColorPreviewToken = useCallback(labelId => ({
    id: ++tokenSequenceRef.current,
    scopeKey: valueRef.current?.previewScopeKey || '',
    labelId
  }), []);
  const updateColorPreview = useCallback((token, color) => {
    const current = valueRef.current;
    if (!token || !/^#[\da-f]{6}$/i.test(String(color || '')) || !current?.canEdit
        || token.scopeKey !== (current.previewScopeKey || '')
        || !current.labels?.some(label => label.id === token.labelId && label.readOnly !== true)) return;
    setStoredColorPreview({ token, scopeKey: token.scopeKey, labelId: token.labelId, color: color.toLowerCase() });
  }, []);
  const clearColorPreview = useCallback(token => {
    if (!token) return;
    setStoredColorPreview(current => current?.token === token ? null : current);
  }, []);
  const currentLabels = Array.isArray(value?.labels) ? value.labels : [];
  const colorPreview = storedColorPreview
    && storedColorPreview.scopeKey === (value?.previewScopeKey || '')
    && value?.canEdit
    && currentLabels.some(label => label.id === storedColorPreview.labelId && label.readOnly !== true)
    ? storedColorPreview
    : null;
  const getLabelColor = useCallback(label => colorPreview?.labelId === label?.id
    ? colorPreview.color
    : label?.color, [colorPreview]);
  const contextValue = {
    ...(value || { labels: [], canEdit: false }),
    colorPreview,
    createColorPreviewToken,
    updateColorPreview,
    clearColorPreview,
    getLabelColor
  };
  return <LinkLabelContext.Provider value={contextValue}>
    {children}
  </LinkLabelContext.Provider>;
}
