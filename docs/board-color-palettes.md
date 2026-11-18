# Board color palettes

Each Home and Board row may store a seven-color default palette in `default_color_palette_json`. New rows choose one palette at creation and keep it. Board color suggestions use the parent Board's effective palette. Board copies keep the source palette.

The selected item color picker shows the active Board's seven colors after its fixed accent colors. The picker keeps palette order and duplicate colors. It applies these suggestions to the item accent color. Note background choices and custom color entry remain separate.

Board item recoloring uses the Board context menu. Selecting a single Board color clears `secondaryColor` and `autoColorIndex`, so the dual-color auto selection does not remain active.

Rows with a null palette remain valid. Reads resolve a null value from the board's existing `created_at` modulo the 15 built-in palettes. The schema upgrade does not fill or change legacy rows. This keeps their current fallback palette stable.

Schema 32 adds the nullable JSON column. For an existing database, stop the service and run `scripts/upgrade-board-default-color-palettes.js` to check the database, then run it with `--apply`. The container wrapper is `scripts/container-upgrade-board-default-color-palettes.sh`.

The migration is non-destructive. It preserves null palette values and validates non-null palette data when the application opens the database. The migration check and apply verify the source schema and SQLite integrity.
