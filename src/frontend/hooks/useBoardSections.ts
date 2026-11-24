import { useCallback, useMemo } from 'react';
import {
  SECTION_CANVAS,
  SECTION_UNSORTED,
  replaceSectionItems,
  selectSectionItems
} from '../../shared/domain/itemSections';

export function useBoardSections({ items, setItems }: any) {
  const canvasItems = useMemo(() => selectSectionItems(items, SECTION_CANVAS), [items]);
  const unsortedItems = useMemo(() => selectSectionItems(items, SECTION_UNSORTED), [items]);

  const replaceSection = useCallback((section: any, update: any) => {
    return setItems((currentItems: any) => {
      const canonicalItems = Array.isArray(currentItems) ? currentItems : [];
      const currentSectionItems = selectSectionItems(canonicalItems, section);
      const nextSectionItems = typeof update === 'function'
        ? update(currentSectionItems)
        : update;
      return replaceSectionItems(canonicalItems, section, nextSectionItems);
    });
  }, [setItems]);

  const setCanvasItems = useCallback((update: any) => replaceSection(SECTION_CANVAS, update), [replaceSection]);
  const setUnsortedItems = useCallback((update: any) => replaceSection(SECTION_UNSORTED, update), [replaceSection]);

  return { canvasItems, unsortedItems, setCanvasItems, setUnsortedItems };
}
