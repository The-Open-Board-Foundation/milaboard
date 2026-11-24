// Fails when raw color values appear outside the files that own them.
// Colors live in src/frontend/styles.css (base colors + semantic tokens).
// Files in CONTENT_COLOR_FILES handle user-chosen colors, palettes, canvas
// drawing or file export, where a raw value is the data itself.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = 'src/frontend';
const CONTENT_COLOR_FILES = new Set([
  'lib/drawingPalette.ts', 'lib/strokes.ts', 'lib/colors.ts',
  'components/DrawingToolbar.tsx', 'components/DrawingStroke.tsx', 'components/DrawingEraser.tsx',
  'components/DrawingSelection.tsx', 'components/BoardCanvas.tsx', 'components/BoardContextMenu.tsx',
  'components/Sidebar.tsx', 'features/settings/SettingsPanelParts.tsx', 'components/LandingPage.tsx',
  'features/colors/ColorSwatchCard.tsx', 'features/items/ItemColorControl.tsx',
  'features/labels/LabelRowActions.tsx', 'features/labels/LinkLabelChips.tsx', 'features/labels/LinkLabelsControl.tsx',
  'features/lines/LineLabel.tsx', 'features/tables/TableCellToolbar.tsx', 'features/documents/DocumentCard.tsx',
  'features/notes/noteMarkStyles.ts', 'features/notes/TextMarkPalette.tsx', 'features/notes/NoteBoardLinkNodeView.tsx',
  'features/notes/NoteContentView.tsx', 'features/notes/NoteCard.tsx', 'features/notes/SyncedNoteLocationsPopup.tsx',
  'features/files/PdfCanvasPreview.tsx', 'features/comments/CommentCard.tsx', 'tools/color/colorTool.tsx'
]);
const COLOR = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;
const SCALE = String.raw`calc\([0-9.]+px ?\* ?var\(--mila-ui-scale(?:,1)?\)\)`;
// Layout rules that must use tokens: z-index layers, type scale, radius scale, spacing units.
const LAYOUT: Array<[RegExp, string]> = [
  [/(?<![\w-])z-\[\d{2,}\]|z-index: *\d{2,}|zIndex: *\d+/, 'use a --z-* layer from styles.css'],
  [new RegExp(String.raw`(?<![\w-])text-\[(?:${SCALE}|(?:9|10|11|12|13|14|15|16)px)\]`), 'use text-ui-2xs to text-ui-xl'],
  [new RegExp(String.raw`(?<![\w-])rounded(?:-[trbl]{1,2})?-\[(?:${SCALE}|[0-9.]+px)\]`), 'use rounded-ui-xs to rounded-ui-2xl'],
  [new RegExp(String.raw`(?<![\w-])-?(?:min-h|min-w|max-h|max-w|size|h|w|px|py|pt|pb|pl|pr|p|mx|my|mt|mb|ml|mr|m|gap-x|gap-y|gap|top|left|right|bottom|inset-x|inset-y|inset)-\[${SCALE}\]`), 'use a spacing unit such as h-8 (4px per unit, scales with the interface size)']
];
LAYOUT.push(
  [/22px -6px/, 'use var(--mila-ctx-shadow)'],
  [/(?<![\w-])duration-(?:100|150|200|300)\b/, 'use duration-fast, duration-normal or duration-slow'],
  [/<[A-Za-z0-9.]+\b[^<>]*? size=\{(?:1[2-9]|20)\}/, 'use size={ICON_SIZE.sm|md|lg|xl} from lib/uiScale']
);
const bad: string[] = [];

function walk(dir: string) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) { walk(path); continue; }
    if (!/\.(tsx?|css)$/.test(name)) continue;
    const rel = path.slice(ROOT.length + 1);
    if (rel.startsWith('exports/') || rel.includes('/exports/')) continue;
    readFileSync(path, 'utf8').split('\n').forEach((line, index) => {
      if (rel === 'styles.css' && /^\s*--mila-[\w-]+:\s*#[0-9a-fA-F]{3,8};/.test(line)) return;
      if (rel === 'styles.css' && /^\s*--mila-ctx-shadow:/.test(line)) return;
      for (const [pattern, hint] of LAYOUT) if (pattern.test(line)) bad.push(`${path}:${index + 1}: ${hint}`);
      if (!CONTENT_COLOR_FILES.has(rel) && COLOR.test(line)) bad.push(`${path}:${index + 1}: ${line.trim().slice(0, 120)}`);
    });
  }
}

walk(ROOT);
if (bad.length) {
  console.error(`Theme violations found. Colors and layout values must come from styles.css.\n${bad.join('\n')}`);
  process.exit(1);
}
console.log('Theme check passed.');
