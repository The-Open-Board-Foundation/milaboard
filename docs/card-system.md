# Bundled card and toolbar extensions

Card definitions are compiled into the app. A definition supplies a renderer,
initial data, sidebar controls, and optional menu and toolbar entries. The
registry checks the definitions when it builds the tool lookup. There is no
runtime extension loader or API for third-party code.

## Shared rules

- [itemTypes.ts](../src/shared/domain/itemTypes.ts) lists saved item types
  and their capabilities. The client and server use it for rules such as
  column membership, comments, and reactions. The toolbar also checks the
  target type's Unsorted capability.
- [toolbar.ts](../src/shared/domain/toolbar.ts) combines toolbar IDs,
  order, placement, default visibility, and the saved item type for each
  creation tile. Settings can read this list without React or card renderers.
- [itemValidation.ts](../src/shared/domain/itemValidation.ts) validates saved
  item data. Server operations also check access and placement. A button or a
  successful client-side check grants no write permission.

Keep saved item types and toolbar IDs stable when changing labels, icons, or
default visibility. An alias creates a card with an existing saved type. For
example, Audio, Video, and Map create Link cards. Sketch creates a Draw card.

## Add a creation variant

Add the ID and placement to the card’s shared definition. Add the tile to its
tool definition. This example adds Heading as a variant of Note.

```ts
// In src/cards/note/shared.ts under toolbar
{ id: 'heading', section: 'more', order: 150, iconShape: 'medium' }

// In the Note tool definition's toolbar array
{
  id: 'heading',
  label: 'Heading',
  icon: Heading1,
  createData: () => ({
    content: {
      type: 'doc',
      content: [{ type: 'heading', attrs: { level: 1, textAlign: 'center' } }]
    },
    backgroundColor: 'transparent'
  })
}
```

The registry merges fresh overrides into the tool's initial data and validates
the result when it resolves a variant. Toolbar clicks, drag previews, and
context menu creation use the same overrides. A tile may supply an
`activate` hook for a specific click behavior. Document uses it to open the
document creation flow. Drag and context menu creation still resolve to the
Document type.

## Add a bundled action

Register the ID in `BUNDLED_ACTION_PLACEMENTS` and add a handler in
[bundledActions.ts](../src/frontend/tools/actions/bundledActions.ts).
The action receives explicit callbacks through `ToolbarActionContext`.
For a dialog, provide a lazy component and call `toggleDialog` from the
handler. The sidebar positions the dialog and closes it when the board scope
changes. The dialog supplies its own focus and dismissal behavior.

## Add a saved card type

Create a folder under `src/cards/<type>/`. Export the shared definition as
the default export of `shared.ts`. Declare the type in `CardModules` there.
Keep React and browser code out of this module. Export one named
`CardDefinition` from `tool.ts` or `tool.tsx`. Keep card views and resize
helpers in the same folder. Both registries find the files automatically.

Add validation and any type-specific support needed by import, export, search, placement, and
read-only rendering. Registering a renderer does not supply these behaviors.

Run `bun run check:cards`, `bun run typecheck`, and `bun run build`.
The card check verifies that each item type has one definition, every toolbar
ID has one owner or handler, and aliases have creation hooks. Use a production
build to check that optional dialogs and other heavy features load on demand.
