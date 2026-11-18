import { createId } from '../../../shared/id';
import { COLUMN_HEADER_HEIGHT, getDefaultItemDimensions, NOTE_DEFAULT_WIDTH_GU } from '../../../shared/domain/itemGeometry';
import { createNoteContent } from '../../../shared/domain/noteContent';
import { validateImportedItems } from '../../../shared/domain/itemValidation';
import { createTodoTask } from '../../../shared/domain/todoContent';
import { GRID_SIZE } from '../../lib/grid';

const categories = [
  { id: 'planning', name: 'Planning' },
  { id: 'creative', name: 'Creative work' },
  { id: 'personal', name: 'Personal' }
];

export const BOARD_TEMPLATE_CATEGORIES = Object.freeze(categories.map(category => Object.freeze(category)));

const templateMetadata = [
  { id: 'project-plan', name: 'Project Plan', description: 'Plan work across a simple three-step board.', category: 'planning', quick: true },
  { id: 'moodboard', name: 'Moodboard', description: 'Collect written color, type, and reference ideas. No images are included.', category: 'creative', quick: true },
  { id: 'creative-brief', name: 'Creative Brief', description: 'Set the goal, audience, message, and deliverables.', category: 'creative', quick: true },
  { id: 'character-profile', name: 'Character Profile', description: 'Organize a character’s identity, traits, and story.', category: 'creative', quick: true },
  { id: 'weekly-plan', name: 'Weekly Plan', description: 'Choose a focus and list the next actions for this week.', category: 'planning', quick: true },
  { id: 'meeting-notes', name: 'Meeting Notes', description: 'Keep the agenda, notes, decisions, and follow-up together.', category: 'planning', quick: false },
  { id: 'reading-list', name: 'Reading List', description: 'Track books and articles you want to read.', category: 'personal', quick: false },
  { id: 'story-outline', name: 'Story Outline', description: 'Shape a story from its opening to its ending.', category: 'creative', quick: false },
  { id: 'trip-planner', name: 'Trip Planner', description: 'Organize preparation, itinerary, and ideas.', category: 'personal', quick: false }
];

export const BOARD_TEMPLATES = Object.freeze(templateMetadata.map(template => Object.freeze(template)));

const DEFAULT_COLUMN_DIMENSIONS = getDefaultItemDimensions('column');
const COLUMN_WIDTH = DEFAULT_COLUMN_DIMENSIONS.width;
const COLUMN_HEIGHT = DEFAULT_COLUMN_DIMENSIONS.height;
const MAX_COLUMNS_PER_ROW = 3;
const COLUMN_GAP = GRID_SIZE * 3;
const ROW_GAP = GRID_SIZE * 4;
const FIRST_X = 88;
const FIRST_Y = 118;
const MAX_TEMPLATE_ITEMS = 8;
const MAX_TEMPLATE_CARDS = 16;
const MAX_TEMPLATE_TASKS = 12;
const ID_PATTERN = /^[0-9A-Za-z_-]{1,128}$/;

const definitions: Record<string, any> = Object.freeze({
  'project-plan': Object.freeze({
    kind: 'columns',
    columns: [
      { title: 'Backlog', examples: ['Define the outcome', 'List the first steps'] },
      { title: 'In progress', examples: ['Current focus'] },
      { title: 'Done', examples: ['Completed work'] }
    ]
  }),
  moodboard: Object.freeze({
    kind: 'columns',
    columns: [
      { title: 'Palette', examples: ['Main color: deep blue\nAccent: warm orange'] },
      { title: 'Typography', examples: ['Headline: bold and clear\nBody: easy to read'] },
      { title: 'Text references', examples: ['A short note about a mood, material, place, or style.'] }
    ]
  }),
  'creative-brief': Object.freeze({
    kind: 'columns',
    columns: [
      { title: 'Goal', examples: ['What should this work achieve?'] },
      { title: 'Audience', examples: ['Who is this for?'] },
      { title: 'Message', examples: ['What should people remember?'] },
      { title: 'Deliverables', examples: ['What will be made?'] }
    ]
  }),
  'character-profile': Object.freeze({
    kind: 'columns',
    columns: [
      { title: 'Identity', examples: ['Name and role'] },
      { title: 'Appearance', examples: ['Describe visible traits.'] },
      { title: 'Personality', examples: ['Strengths, habits, and conflicts'] },
      { title: 'Story', examples: ['A key memory or turning point'] }
    ]
  }),
  'weekly-plan': Object.freeze({
    kind: 'columns',
    columns: [
      { title: 'Monday', examples: ['Choose a focus for the day.'] },
      { title: 'Tuesday', examples: ['Plan the next action.'] },
      { title: 'Wednesday', examples: ['Add an important task.'] },
      { title: 'Thursday', examples: ['Leave time to review progress.'] },
      { title: 'Friday', examples: ['Note what is complete.'] }
    ]
  }),
  'meeting-notes': Object.freeze({
    kind: 'columns',
    columns: [
      { title: 'Agenda', examples: ['Topics to discuss'] },
      { title: 'Notes', examples: ['Key points'] },
      { title: 'Decisions', examples: ['What did we decide?'] },
      { title: 'Follow-up', examples: ['Action and owner'] }
    ]
  }),
  'reading-list': Object.freeze({
    kind: 'todo',
    title: 'Reading list',
    examples: ['Title or link to read', 'Add a note after reading']
  }),
  'story-outline': Object.freeze({
    kind: 'columns',
    columns: [
      { title: 'Opening', examples: ['Introduce the setting and character.'] },
      { title: 'Turning point', examples: ['What changes the situation?'] },
      { title: 'Ending', examples: ['How does the story resolve?'] }
    ]
  }),
  'trip-planner': Object.freeze({
    kind: 'columns',
    columns: [
      { title: 'Before you go', examples: ['Things to prepare'] },
      { title: 'Itinerary', examples: ['A place or activity to visit'] },
      { title: 'Ideas', examples: ['Food, places, or questions to check'] }
    ]
  })
});

const makeIdFactory = (idFactory: any) => {
  if (typeof idFactory !== 'function') throw new TypeError('Template idFactory must be a function.');
  const used = new Set<any>();
  return () => {
    const id = idFactory();
    if (typeof id !== 'string' || !ID_PATTERN.test(id) || used.has(id)) {
      throw new TypeError('Template idFactory must return unique valid IDs.');
    }
    used.add(id);
    return id;
  };
};

const makeNoteCard = (id: any, text: any) => ({
  id,
  type: 'note',
  data: {
    ...getDefaultItemDimensions('note'),
    width: 338,
    widthGU: NOTE_DEFAULT_WIDTH_GU,
    autoHeight: true,
    content: createNoteContent(text)
  }
});

const estimateNoteHeight = (text: any) => {
  const lines = String(text).split('\n').reduce((total, line) => (
    total + Math.max(1, Math.ceil(line.length / 38))
  ), 0);
  return getDefaultItemDimensions('note').height + Math.max(0, lines - 1) * 24;
};

const estimateTemplateColumnHeight = (column: any, keepExampleContent: any) => {
  const examples = keepExampleContent ? column.examples : [];
  // These catalog notes are short and bounded. Reserve conservative space for
  // their text and card spacing; this is a template layout estimate, not a
  // general column geometry calculation.
  const cardStackHeight = examples.reduce((total: any, text: any) => total + estimateNoteHeight(text), 0)
    + Math.max(0, examples.length - 1) * 16;
  const contentHeight = COLUMN_HEADER_HEIGHT + 24 + cardStackHeight + 16;
  return Math.max(COLUMN_HEIGHT, contentHeight);
};

const getTemplateRowY = (columns: any, index: any, keepExampleContent: any) => {
  const rowIndex = Math.floor(index / MAX_COLUMNS_PER_ROW);
  let y = FIRST_Y;
  for (let row = 0; row < rowIndex; row += 1) {
    const rowColumns = columns.slice(row * MAX_COLUMNS_PER_ROW, (row + 1) * MAX_COLUMNS_PER_ROW);
    const rowHeight = Math.max(...rowColumns.map((column: any) => estimateTemplateColumnHeight(column, keepExampleContent)));
    y += rowHeight + ROW_GAP;
  }
  return y;
};

const makeColumn = (id: any, title: any, cards: any, index: any, rowY: any) => ({
  id,
  type: 'column',
  x: FIRST_X + (index % MAX_COLUMNS_PER_ROW) * (COLUMN_WIDTH + COLUMN_GAP),
  y: rowY,
  data: {
    ...DEFAULT_COLUMN_DIMENSIONS,
    width: COLUMN_WIDTH,
    title,
    cards,
    collapsed: false
  }
});

const makeTodo = (id: any, definition: any, taskId: any, keepExampleContent: any) => ({
  id,
  type: 'todo',
  x: FIRST_X,
  y: FIRST_Y,
  data: {
    ...getDefaultItemDimensions('todo'),
    title: definition.title,
    showTitle: true,
    titlePromptDismissed: true,
    tasks: keepExampleContent
      ? definition.examples.map((text: any) => createTodoTask({ id: taskId(), text }))
      : []
  }
});

/**
 * Create fresh board items from a built-in, text-only template.
 * The caller must apply the returned array as one guarded board operation.
*/
export const createBoardTemplateItems = (templateId: string, options: {keepExampleContent?: boolean, idFactory?: () => string} = {}): Array<Record<string, any>> => {
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new TypeError('Template options are invalid.');
  }
  if (options.keepExampleContent !== undefined && typeof options.keepExampleContent !== 'boolean') {
    throw new TypeError('Template example-content option must be boolean.');
  }
  const keepExampleContent = options.keepExampleContent === true;
  const allocateId = makeIdFactory(options.idFactory === undefined ? createId : options.idFactory);
  const definition = definitions[templateId];
  if (!definition) throw new RangeError('Unknown board template.');

  let items;
  if (definition.kind === 'columns') {
    if (definition.columns.length > MAX_TEMPLATE_ITEMS) throw new RangeError('Template has too many items.');
    let cardCount = 0;
    items = definition.columns.map((column: any, index: any) => {
      const examples = keepExampleContent ? column.examples : [];
      cardCount += examples.length;
      const cards = examples.map((text: any) => makeNoteCard(allocateId(), text));
      return makeColumn(allocateId(), column.title, cards, index, getTemplateRowY(definition.columns, index, keepExampleContent));
    });
    if (cardCount > MAX_TEMPLATE_CARDS) throw new RangeError('Template has too many example cards.');
  } else if (definition.kind === 'todo') {
    if (definition.examples.length > MAX_TEMPLATE_TASKS) throw new RangeError('Template has too many example tasks.');
    const id = allocateId();
    items = [makeTodo(id, definition, allocateId, keepExampleContent)];
  } else {
    throw new TypeError('Template definition is invalid.');
  }

  const validationError = validateImportedItems(items);
  if (validationError) throw new TypeError(`Built-in template data is invalid: ${validationError}`);
  return items;
};
