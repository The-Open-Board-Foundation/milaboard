# Board item model

Every top-level board item has this shape:

```js
{
 id: string,
 type: 'arrow' | 'board' | 'column' | 'draw' | 'link' | 'note' | 'shortcut' | 'todo',
 x: number,
 y: number,
 data: object
}
```

Item ids are globally unique. Coordinates are board-world coordinates. Type-specific fields belong in `data`.

Columns contain coordinate-free card representations in `data.cards`. Arrows refer to top-level item ids or fixed world-space points. Removing or nesting an arrow endpoint removes the now-unrenderable arrow.

Canonical item types live in `src/shared/domain/itemTypes.ts`; transformations live in `src/shared/domain/boardItems.ts`. UI code should use these operations instead of reimplementing structural rules.
