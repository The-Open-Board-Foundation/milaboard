export function updateMarqueeGesture({ activeDrag, worldX, worldY, setSelectionBox, latest, getItemSize, setSelectedItemIds }: any) {
      setSelectionBox((prev: any) => ({ ...prev, endX: worldX, endY: worldY }));
      const minX = Math.min(activeDrag.startX, worldX);
      const maxX = Math.max(activeDrag.startX, worldX);
      const minY = Math.min(activeDrag.startY, worldY);
      const maxY = Math.max(activeDrag.startY, worldY);

      const newSelectedIds = latest.current.items.filter((item: any) => {
        const { w, h } = getItemSize(item);
        return !(item.x > maxX || item.x + w < minX || item.y > maxY || item.y + h < minY);
      }).map((i: any) => i.id);

      // Only publish a new selection when membership actually changed
      const prevIds = latest.current.selectedItemIds;
      if (newSelectedIds.length !== prevIds.length || newSelectedIds.some((id: any, index: any) => id !== prevIds[index])) {
        setSelectedItemIds(newSelectedIds);
      }
}
