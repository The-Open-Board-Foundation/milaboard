# Card system

Every card type is described by one `CardDefinition`. The definition lives in
the tool file of the card, for example `src/frontend/tools/note/noteTool.tsx`.
`src/frontend/tools/registry.tsx` lists all definitions once. It builds the
toolbar, the sidebar panels, the context menus and the tool lookup from that
list.

## Where things are

- `tools/cardConfiguration.ts` has the interfaces: `CardDefinition`,
 `CardProps`, `CardTool`, `CardSidebarDefinition`, `CardMenuDefinition`,
 `ToolbarDefinition`.
- `tools/toolContext.ts` has `ToolItem` and `ToolContext`. `ToolContext` names
 every field the canvas gives to a card.
- `tools/cardCapabilities.ts` holds the capability entries used by card
 definitions and other code. It can be used without loading the registry.
- The card components and their helpers stay in `src/frontend/features`.

## Fields of a definition

| Field | Meaning |
|---|---|
| `type` | The item type name. |
| `component` | The component that draws the card. It takes `CardProps`. |
| `unsortedComponent` | Optional component for the Unsorted panel. |
| `createTool` | Makes the tool object with the initial data and double click rule. |
| `sidebar` | The sidebar panel for a selected or edited card. |
| `menu` | Options for the context menu. |
| `toolbar` | The tile in the sidebar tool list. |
| `moreToolbars` | Tiles in the More panel. |
| `hidden` | The card has no tile and no "New" menu entry. |
| `capabilities` | Facts such as `boardReference`, `readOnlyOpen`, `readOnlyMenu`, `line`. |

## Which fields each type fills

| Type | Component | Unsorted component | Create tool | Sidebar | Menu | Toolbar | More toolbars | Hidden | Capabilities |
|---|---|---|---|---|---|---|---|---|---|
| note | yes | - | yes | yes | yes | yes | heading | no | - |
| link | yes | - | yes | yes | yes | yes | audio, video | no | readOnlyMenu |
| todo | yes | - | yes | yes | - | yes | - | no | - |
| comment | yes | - | yes | yes | - | yes | - | no | - |
| document | yes | - | yes | yes | yes | - | document | no | - |
| file | yes | - | yes | yes | - | yes | - | no | readOnlyOpen, readOnlyMenu |
| color | yes | - | yes | yes | - | - | color | no | - |
| table | yes | - | yes | yes | - | yes | - | no | - |
| board | yes | yes | yes | yes | yes | yes | - | no | boardReference, readOnlyOpen, readOnlyMenu |
| shortcut | yes | yes | yes | yes | yes | - | - | yes | boardReference, readOnlyOpen, readOnlyMenu |
| column | yes | - | yes | yes | - | yes | - | no | - |
| draw | yes | yes | yes | yes | - | yes | sketch | no | - |
| arrow | yes | - | yes | yes | - | yes | - | yes | line |

## How to add a card type

1. Add the type name to `ITEM_TYPES` in `src/shared/domain/itemTypes.ts`.
2. Write the component and give it `CardProps`.
3. In a new tool file, export a `CardDefinition` and add it to
 `cardDefinitions` in `registry.tsx`.
4. Run `bun run check`. The script `check:cards` fails when a type has no
 definition, or when a definition lacks `sidebar`, `component` or
 `createTool`, or when a visible card has no toolbar tile. The compiler fails
 when a definition lacks `component`. The build runs both checks as well.

## Type checks that stay outside the definitions


Some code still compares an item type with a name, for example
`item.type === 'note'`. These checks stay for these reasons.

| Where | Reason |
|---|---|
| `AuthenticatedWorkspace.tsx`, `hooks/usePointerInteractions.ts`, `hooks/useItemActions.ts`, `hooks/useBoardKeyboardShortcuts.ts`, `hooks/useBoardUtilityShortcuts.ts`, `hooks/useAddAnotherItem.ts` | Commands such as create, convert, drag and keyboard actions. Each branch is different logic for one type. A flag would only move the branch. |
| `features/boards/useBoardCopyCommands.ts`, `features/boards/*CloneIntents.ts`, `features/boards/recovery*.ts`, `features/boards/serverItemCommands.ts`, `features/boards/itemPlacement.ts` | Copy, clone, paste and recovery rules. They compare a type with the target type. |
| `hooks/useOperationCoordinator.ts` | Saves operations. It reads fields that exist only for some types. |
| `features/exports/*` | Export writers. Each writer prints one type its own way. |
| `features/public-sharing/*`, `features/trash/*`, `components/RecoveryArchivePanel.tsx` | Read-only views that draw a type by name. |
| `features/canvas/*` | Size and overlap rules per type. They depend on the data of the type. |
| `features/comments/*`, `features/labels/*`, `features/search/*`, `lib/search.ts`, `lib/boardReferences.ts`, `features/files/*` | Rules that read the data of one type, or compare two types. |
| `components/UnsortedPanel.tsx`, `components/Sidebar.tsx`, `components/BoardCanvas.tsx`, `components/BoardContextMenu.tsx`, `components/BoardItem.tsx`, `tools/column/columnTool.tsx` | The rules that were the same for several types moved into capabilities and sidebar flags. The rest depends on the data of one type, for example a note with auto height, a link with an open editor, or a comment that is collapsed. |

A rule moves into the definition when two or more places ask the same question
about a type. The questions that moved are: does the card point at a board,
does it open in a read-only board, does it keep a menu in a read-only board,
is it a line, does the color control offer a background, and does the card
have a background color.
