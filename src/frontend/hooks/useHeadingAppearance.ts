import { useLayoutEffect } from 'react';

const HEADING_FONT_PROPERTY = '--mila-heading-font';
const STYLIZED_HEADING_FONT = "Tiempos, Georgia, 'Times New Roman', times, serif";
const SANS_HEADING_FONT = 'var(--font-sans)';

export function useHeadingAppearance(stylizedHeadings = true) {
  useLayoutEffect(() => {
    if (typeof document === 'undefined') return undefined;

    const root = document.documentElement;
    const previousValue = root.style.getPropertyValue(HEADING_FONT_PROPERTY);
    const previousPriority = root.style.getPropertyPriority(HEADING_FONT_PROPERTY);
    const previousAppearance = root.getAttribute('data-stylized-headings');
    root.setAttribute('data-stylized-headings', String(stylizedHeadings));
    root.style.setProperty(
      HEADING_FONT_PROPERTY,
      stylizedHeadings ? STYLIZED_HEADING_FONT : SANS_HEADING_FONT
    );

    return () => {
      if (previousAppearance === null) root.removeAttribute('data-stylized-headings');
      else root.setAttribute('data-stylized-headings', previousAppearance);
      if (previousValue) {
        root.style.setProperty(HEADING_FONT_PROPERTY, previousValue, previousPriority);
      } else {
        root.style.removeProperty(HEADING_FONT_PROPERTY);
      }
    };
  }, [stylizedHeadings]);
}
