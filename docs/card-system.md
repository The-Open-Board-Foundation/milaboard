# Card system

Every card type is described by one `CardDefinition`. The definition lives in
the tool file of the card, for example `src/frontend/tools/note/noteTool.tsx`.
`src/frontend/tools/registry.tsx` lists all definitions once. It builds the
tool lookup and sidebar panels from that list. Shared toolbar placements
set the order, defaults, and drop targets for bundled tools.

## Where things are

- `tools/cardConfiguration.ts` has the interfaces: `CardDefinition`,
 `CardProps`, `CardTool`, `CardSidebarDefinition`, `CardMenuDefinition`,
 `ToolbarDefinition`.
- `tools/toolContext.ts` has `ToolItem` and `ToolContext`. `ToolContext` names
 every field the canvas gives to a card.
- `src/shared/domain/itemTypes.ts` declares board item types and capabilities.
 It controls which types support comments, reactions, GitHub attachments,
 and drops into Unsorted. The frontend capability helpers can run without
 loading the registry.
- `src/shared/domain/toolbar.ts` defines stable toolbar IDs and placement.
 Each entry sets its section and can specify a drop target and initial data.
 Settings and sidebar layout use the same entries.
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
| `toolbar` | The primary tile. It can create a card or run an action. |
| `moreToolbars` | Additional tiles. Their placement sets where they appear by default. |
| `hidden` | The card is omitted from the standard card drag previews. It can still declare a toolbar tile. |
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

1. Add the type name to `ITEM_TYPES` and its capabilities to `ITEM_CAPABILITIES` in `src/shared/domain/itemTypes.ts`.
2. Write the component and give it `CardProps`.
3. In a new tool file, export a `CardDefinition` and add it to
 `cardDefinitions` in `registry.tsx`.
4. Give each tile an entry in `TOOLBAR_PLACEMENTS`. Keep its ID stable
 because user settings store it. Set `drop` when dragging the tile creates
 a different item type. For example, Heading creates a Note with initial
 heading content.
5. Run `bun run check`. The card check verifies that each item type has one
 registered definition and that each tile has one placement.

## Toolbar layout

The toolbar fits the available sidebar height. It uses compact controls when
they can keep more tiles in the sidebar. Tiles that no longer fit move into
More. This includes selected actions such as Upload. Card tiles that the user
deselects in settings remain in More. The sidebar omits deselected actions and
retired tiles.

## Add a bundled toolbar action

GitHub is an example of a toolbar action with a lazy dialog.

1. Add a stable ID to `bundledActions` in `src/shared/domain/toolbar.ts`.
   Use the `actions` section. Set `defaultVisible` to choose whether new
   settings select the action. Its position in the list sets its toolbar
   and settings order. Keep the ID when you rename the action.
2. Add an entry with that ID in
   `src/frontend/tools/actions/bundledActions.ts`. Supply a label, icon,
   `available` flag, and `invoke` handler. An unavailable action is absent
   from the toolbar and settings. Its ID stays valid in saved settings.
3. For an action that opens a dialog, add `dialog` with its preferred
   height and a component loaded with `lazy(() => import('./YourDialog'))`.
   Call `toggleDialog()` from `invoke`. The sidebar places the dialog
   beside the toolbar and closes it when the board scope changes. The
   dialog implements its own dismissal and focus behavior.
4. Run `bun run check:cards` and `bun run typecheck`.

The registration accepts code bundled with the app. A new action can use the
typed toolbar context. Add any new workspace callback to that context
explicitly. GitHub uses the current board ID and the existing edit capability.
The server continues to check access for its requests. Toolbar availability
controls display. It grants no board or integration permissions.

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
