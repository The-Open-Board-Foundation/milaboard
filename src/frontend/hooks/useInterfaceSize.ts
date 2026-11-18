import { createContext, useContext, useLayoutEffect } from 'react';
import { getInterfaceScale, normalizeInterfaceSize } from '../../shared/domain/settings';

export const InterfaceScaleContext = createContext<any>(1);

export const useInterfaceScale = () => useContext(InterfaceScaleContext);

export function useInterfaceSize(interfaceSize: any) {
  const normalizedSize = normalizeInterfaceSize(interfaceSize);
  const scale = getInterfaceScale(normalizedSize);

  useLayoutEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const root = document.documentElement;
    const previousSize = root.getAttribute('data-interface-size');
    const previousInterfaceScale = root.style.getPropertyValue('--mila-interface-scale');
    const previousInterfaceScalePriority = root.style.getPropertyPriority('--mila-interface-scale');

    root.setAttribute('data-interface-size', normalizedSize);
    root.style.setProperty('--mila-interface-scale', String(scale));

    return () => {
      if (previousSize === null) root.removeAttribute('data-interface-size');
      else root.setAttribute('data-interface-size', previousSize);
      if (previousInterfaceScale) root.style.setProperty('--mila-interface-scale', previousInterfaceScale, previousInterfaceScalePriority);
      else root.style.removeProperty('--mila-interface-scale');
    };
  }, [normalizedSize, scale]);

  return scale;
}
