/** Return true when a Column has a direct Link child with this label ID. */
export const columnHasDirectLabelLink = (item, labelId) => typeof labelId === 'string'
  && labelId.length > 0
  && item?.type === 'column'
  && Array.isArray(item.data?.cards)
  && item.data.cards.some(card => card?.type === 'link'
    && Array.isArray(card.data?.labels)
    && card.data.labels.includes(labelId));
