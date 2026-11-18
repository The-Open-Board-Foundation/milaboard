export const SECTION_CANVAS = 'canvas';
export const SECTION_UNSORTED = 'unsorted';
const VALID_SECTIONS = new Set<any>([SECTION_CANVAS, SECTION_UNSORTED]);

export const itemSection = (item: any) => item?.section ?? SECTION_CANVAS;

export const hasValidItemSection = (item: any) => Boolean(item && typeof item === 'object')
  && (!Object.hasOwn(item, 'section') || VALID_SECTIONS.has(item.section));

export const normalizeNewItemSection = (item: any) => {
  if (!item || typeof item !== 'object') return null;
  if (!Object.hasOwn(item, 'section')) return { ...item, section: SECTION_CANVAS };
  return VALID_SECTIONS.has(item.section) ? item : null;
};

export const selectSectionItems = (items: any, section: any) => (Array.isArray(items) ? items : [])
  .filter((item) => itemSection(item) === section);

const normalizeSectionItem = (item: any, section: any) => (
  item && typeof item === 'object' && item.section !== section
    ? { ...item, section }
    : item
);

export const replaceSectionItems = (allItems: any, section: any, nextSectionItems: any) => {
  const currentItems = Array.isArray(allItems) ? allItems : [];
  const requestedItems = Array.isArray(nextSectionItems) ? nextSectionItems : [];
  const uniqueItems: any[] = [];
  const incomingIds = new Set<any>();

  for (const item of requestedItems) {
    const id = item?.id;
    if (id !== undefined && id !== null) {
      if (incomingIds.has(id)) continue;
      incomingIds.add(id);
    }
    uniqueItems.push(normalizeSectionItem(item, section));
  }

  const result: any[] = [];
  let nextIndex = 0;
  for (const item of currentItems) {
    if (itemSection(item) === section) {
      if (nextIndex < uniqueItems.length) result.push(uniqueItems[nextIndex++]);
      continue;
    }
    if (item?.id !== undefined && incomingIds.has(item.id)) continue;
    result.push(item);
  }

  while (nextIndex < uniqueItems.length) result.push(uniqueItems[nextIndex++]);
  return result;
};
