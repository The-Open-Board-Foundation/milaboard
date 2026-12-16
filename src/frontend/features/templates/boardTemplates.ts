import { createId } from '../../../shared/id';
import { COLUMN_HEADER_HEIGHT, getDefaultItemDimensions, NOTE_DEFAULT_WIDTH_GU } from '../../../shared/domain/itemGeometry';
import { createNoteContent } from '../../../shared/domain/noteContent';
import { validateImportedItems } from '../../../shared/domain/itemValidation';
import { createTableContent, setTableCellContent } from '../../../shared/domain/tableContent';
import { createTodoTask } from '../../../shared/domain/todoContent';
import { GRID_SIZE } from '../../lib/grid';

const categoryNames = {
  planning: 'Planning', creative: 'Creative work', writing: 'Writing and story',
  research: 'Research and learning', events: 'Events and travel', personal: 'Personal',
  agency: 'Agency work', architecture: 'Architecture', art: 'Art', branding: 'Branding',
  campaigns: 'Campaigns', content: 'Content', craft: 'Craft', direction: 'Creative direction',
  fashion: 'Fashion', film: 'Film and TV', games: 'Game design', graphics: 'Graphic design',
  illustration: 'Illustration', interiors: 'Interiors', lifestyle: 'Lifestyle', logos: 'Logo design',
  marketing: 'Marketing', moodboards: 'Moodboards', motion: 'Motion design', photography: 'Photography',
  podcasts: 'Podcasts', product: 'Product design', productivity: 'Productivity',
  renovation: 'Renovation', software: 'Software', startups: 'Startups', strategy: 'Strategy',
  students: 'Students and education', ux: 'UX and UI', websites: 'Websites'
} as const;

export type TemplateCategoryId = keyof typeof categoryNames;
export type TemplateCategory = { id: TemplateCategoryId | 'custom'; name: string; count: number; loading?: boolean };
export type TemplateMetadata = {
  id: string;
  name: string;
  description: string;
  category: TemplateCategory['id'];
  tags?: readonly TemplateCategoryId[];
  quick: boolean;
  topPick?: boolean;
  customBoardId?: string;
};

const categories = (Object.entries(categoryNames) as [TemplateCategoryId, string][])
  .map(([id, name]) => ({ id, name }));
export const BOARD_TEMPLATE_CATEGORIES = Object.freeze(categories);

export function belongsToCategory(template: TemplateMetadata, category: TemplateCategory['id']) {
  return template.category === category || (category !== 'custom' && Boolean(template.tags?.includes(category)));
}

export function countTemplateCategories(templates: readonly TemplateMetadata[]): TemplateCategory[] {
  return BOARD_TEMPLATE_CATEGORIES.flatMap(category => {
    const count = templates.filter(template => belongsToCategory(template, category.id)).length;
    return count ? [{ ...category, count }] : [];
  });
}

const templateMetadata: TemplateMetadata[] = [
  { id: 'project-plan', name: 'Project Plan', description: 'Plan a neighborhood tool library with tasks, decisions, and a budget.', category: 'planning', quick: true, topPick: true, tags: ['productivity', 'strategy'] },
  { id: 'moodboard', name: 'Moodboard', description: 'Set the palette, typography, and materials for a coastal exhibition.', category: 'creative', quick: true, tags: ['moodboards', 'direction', 'art'] },
  { id: 'creative-brief', name: 'Creative Brief', description: 'Set the goal, audience, message, and deliverables.', category: 'creative', quick: true, tags: ['agency', 'direction', 'campaigns'] },
  { id: 'character-profile', name: 'Character Profile', description: 'Develop a cartographer for a story about a changing harbor.', category: 'writing', quick: true, tags: ['film', 'games', 'illustration'] },
  { id: 'weekly-plan', name: 'Weekly Plan', description: 'Choose a focus and list the next actions for this week.', category: 'planning', quick: true, tags: ['productivity', 'students'] },
  { id: 'meeting-notes', name: 'Meeting Notes', description: 'Keep the agenda, notes, decisions, and follow-up together.', category: 'planning', quick: false },
  { id: 'reading-list', name: 'Reading List', description: 'Track books and articles you want to read.', category: 'personal', quick: false },
  { id: 'story-outline', name: 'Story Outline', description: 'Outline a mystery about a radio signal from a closed lighthouse.', category: 'writing', quick: false },
  { id: 'trip-planner', name: 'Trip Planner', description: 'Plan a two-day rail trip with a weather fallback.', category: 'events', quick: false },
  { id: 'user-research', name: 'User Research', description: 'Plan interviews, collect evidence, and test ideas for a repair service.', category: 'research', quick: false, tags: ['product', 'ux'] },
  { id: 'study-plan', name: 'Study Plan', description: 'Practice introductory statistics with exercises and a review schedule.', category: 'research', quick: false, tags: ['students', 'productivity'] },
  { id: 'event-runbook', name: 'Event Runbook', description: 'Prepare and run a community seed swap.', category: 'events', quick: false },
  { id: 'home-project', name: 'Home Project', description: 'Plan a small balcony garden from measurements to maintenance.', category: 'personal', quick: false }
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

interface ExampleColumn { title: string; examples: string[] }
export type TemplateDefinition = { kind: 'columns'; columns: ExampleColumn[] } | { kind: 'todo'; title: string; examples: string[] };
export const columns = (...entries: [string, ...string[]][]): TemplateDefinition => ({
  kind: 'columns', columns: entries.map(([title, ...examples]) => ({ title, examples }))
});

const definitions: Record<string, TemplateDefinition> = {
  'project-plan': columns(
    ['Scope', 'Neighborhood tool library\nOpen a Saturday lending desk in the community hall. Start with 20 tools and a four-week trial.', 'Success criteria\nAt least 25 loans during the trial. Every loan has a due date and a named volunteer.'],
    ['Delivery', 'Week 1\nConfirm hall access and measure the storage area. Ask volunteers which tools they can maintain.', 'Week 2\nLabel inventory, print loan cards, and run a practice checkout before opening.'],
    ['Risks and decisions', 'Safety check\nInspect tools before each loan. Set damaged items aside until a volunteer can repair them.', 'Storage decision\nUse the locked cupboard by the entrance. Review capacity after two Saturdays.']
  ),
  moodboard: columns(
    ['Palette', 'Harbor blue and chalk white form the base. Use signal orange only for directions and labels.', 'Check every label in daylight and under the exhibition lights.'],
    ['Typography', 'Use a wide, plain heading for the room names and a smaller sans-serif style for object labels.', 'Set a sample label with the longest artist name before choosing a column width.'],
    ['Materials', 'Use unfinished birch for the plinths and navy fabric behind the maps.', 'Collect samples of rope, frosted glass, and weathered metal for the display team.']
  ),
  'creative-brief': columns(
    ['Goal', 'Make the repair café easier to find and help first-time visitors bring repairable items.', 'Measure how many people arrive with the parts and chargers they need.'],
    ['Audience', 'Neighbors who own a broken household item and have never attended a repair event.', 'Most visitors will read the message on a phone or from across the noticeboard.'],
    ['Message', 'Bring one small broken item and learn how to fix it with a volunteer.', 'Put the date and address first. Use a short list to explain what to bring.'],
    ['Deliverables', 'One A4 poster, one square notice, and a one-page volunteer checklist.', 'Print and review a full-size poster with the venue manager before distribution.']
  ),
  'character-profile': columns(
    ['Identity', 'Iona Vale, harbor cartographer. She records the tidal channels for a ferry cooperative.', 'She carries a folding ruler that belonged to her mother.'],
    ['Habits', 'Iona checks each tide marker twice and writes down corrections in violet ink.', 'She avoids the radio tower since a storm cut its power during her first solo survey.'],
    ['Conflict', 'A new channel appears on her map overnight. Reporting it would stop the ferry and strand the island school.', 'She must choose between following the survey rules and asking the ferry captain to investigate with her.']
  ),
  'weekly-plan': columns(
    ['Monday', 'Confirm the workshop venue. Share a draft schedule with the volunteers.'],
    ['Tuesday', 'Prepare a materials list. Check which tools the venue already has.'],
    ['Wednesday', 'Run a 30-minute practice session with two volunteers. Record unclear steps.'],
    ['Thursday', 'Revise the handout. Print a sample and check that all diagrams are readable.'],
    ['Friday', 'Pack the supplies. Send arrival times and a contact number to the team.']
  ),
  'meeting-notes': columns(
    ['Agenda', 'Review the first two tool library sessions. Decide which tools to add and how to reduce the queue.'],
    ['Observations', 'The queue was longest from 10:00 to 10:30. Most borrowers asked for a drill or a set of spanners.'],
    ['Decisions', 'Open a second checkout desk for the first half hour. Try one additional drill for two weeks.'],
    ['Follow-up', 'Maya will arrange the second desk by Thursday. Leon will add loan counts to the next review.']
  ),
  'reading-list': { kind: 'todo', title: 'Reading list', examples: ['The Summer Book, Tove Jansson', 'The Dispossessed, Ursula K. Le Guin', 'A Field Guide to Getting Lost, Rebecca Solnit', 'Compare how two authors describe a place.'] },
  'story-outline': columns(
    ['Opening', 'A night ferry hears its own call sign from a lighthouse that closed twenty years ago.', 'A deckhand keeps the recording when the captain reports radio interference.'],
    ['Turning point', 'The signal contains tide readings for the following morning. One reading would leave the ferry grounded.', 'The deckhand takes the recording to a retired radio technician.'],
    ['Ending', 'The crew follows the new route and finds a boat caught in the old channel.', 'The deckhand leaves the lighthouse frequency on after the coast guard closes the case.']
  ),
  'trip-planner': columns(
    ['Before departure', 'Book Saturday morning rail tickets. Download the station map and reserve a room near the market.', 'Pack waterproof shoes and check the last train home.'],
    ['Saturday', 'Leave bags at the hotel. Walk the river path to the market. Meet at the west gate at noon.', 'If the river path is closed, visit the town museum before lunch.'],
    ['Sunday', 'Visit the botanical garden when it opens. Allow 40 minutes to reach the station.', 'Save receipts and add useful stops to the board on the ride home.']
  ),
  'user-research': columns(
    ['Questions', 'How do residents decide whether to repair a small appliance?', 'Where do they get stuck between finding instructions and starting a repair?'],
    ['Evidence', 'Recruit six people who attempted a repair in the last month. Ask each person to describe one attempt.', 'Separate direct observations from guesses about motivation.'],
    ['Next experiment', 'Give participants a short repair intake checklist. Record whether it helps them find the model number and list the symptoms.']
  ),
  'study-plan': columns(
    ['Concepts', 'Explain the difference between a sample and a population. Give a practical example of each.', 'Describe how an outlier changes a mean and a median.'],
    ['Practice', 'Calculate the mean, median, and range for five daily temperatures.', 'Draw a histogram for twelve travel times and explain its shape.'],
    ['Review', 'On Friday, solve the two hardest questions again from memory.', 'Write one question to ask at the next tutorial.']
  ),
  'event-runbook': columns(
    ['Setup', 'Open the hall at 08:30. Put two tables by the entrance for labels and a separate table for shared seed packets.', 'Keep the right-hand door clear for arrivals.'],
    ['During the swap', 'Ask each guest to write the plant name and harvest year on each packet.', 'At 11:00, offer a short demonstration on drying tomato seeds.'],
    ['Close', 'Count the unopened packets and label the storage boxes. Return the room key to the caretaker.', 'Send the volunteers the packet count and the date of the next swap.']
  ),
  'home-project': columns(
    ['Measure', 'The balcony has 140 cm of rail space and gets morning sun. Leave a path to the drain.', 'Check the weight limit with the building manager before buying planters.'],
    ['Buy and plant', 'Use two railing planters for herbs and one low pot for a tomato. Buy drip trays for all pots.', 'Plant the herbs after the last frost. Label each pot with the sowing date.'],
    ['Maintain', 'Check the soil every morning during the first week. Record which pots dry out first.', 'Move the basil inside if the overnight temperature drops below 10 °C.']
  )
};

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
export const createBoardTemplateItems = (templateId: string, options: {keepExampleContent?: boolean, idFactory?: () => string} = {}, extraDefinition?: TemplateDefinition): Array<Record<string, any>> => {
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new TypeError('Template options are invalid.');
  }
  if (options.keepExampleContent !== undefined && typeof options.keepExampleContent !== 'boolean') {
    throw new TypeError('Template example-content option must be boolean.');
  }
  const keepExampleContent = options.keepExampleContent === true;
  const allocateId = makeIdFactory(options.idFactory === undefined ? createId : options.idFactory);
  const definition = Object.hasOwn(definitions, templateId) ? definitions[templateId] : extraDefinition;
  if (!definition) throw new RangeError('Unknown board template.');

  let items;
  if (definition.kind === 'columns') {
    if (definition.columns.length > MAX_TEMPLATE_ITEMS) throw new RangeError('Template has too many items.');
    let cardCount = 0;
    items = definition.columns.map((column: any, index: any) => {
      const examples = keepExampleContent ? column.examples : [];
      cardCount += examples.length;
      const cards = examples.map((text: any) => makeNoteCard(allocateId(), text));
      const item = makeColumn(allocateId(), column.title, cards, index, getTemplateRowY(definition.columns, index, keepExampleContent));
      item.data.height = estimateTemplateColumnHeight(column, keepExampleContent);
      return item;
    });
    if (templateId === 'project-plan') {
      const rowY = getTemplateRowY(definition.columns, MAX_COLUMNS_PER_ROW, keepExampleContent);
      const tasks = makeTodo(allocateId(), {
        title: 'Launch checklist',
        examples: ['Confirm the hall booking', 'Check the first 20 tools', 'Schedule two volunteers for each Saturday', 'Print loan cards', 'Review the trial after four weeks']
      }, allocateId, keepExampleContent);
      tasks.y = rowY;
      if (keepExampleContent) tasks.data.tasks[0].completed = true;
      const table = createTableContent({ rows: 5, columns: 3, createLocalId: allocateId });
      let budget: ReturnType<typeof setTableCellContent> = { ...table, showTitle: true, title: 'Trial budget (EUR)' };
      const values = [['Item', 'Planned', 'Spent'], ['Tool labels', '24', '18'], ['Storage bins', '80', '64'], ['Safety supplies', '55', '0'], ['Total', '=SUM(B2:B4)', '=SUM(C2:C4)']];
      for (const [row, valuesInRow] of values.entries()) {
        for (const [column, text] of valuesInRow.entries()) {
          if (keepExampleContent || row === 0) budget = setTableCellContent(budget, table.rows[row].id, table.columns[column].id, createNoteContent(text));
        }
      }
      items = [...items, tasks, { id: allocateId(), type: 'table', x: FIRST_X + COLUMN_WIDTH + COLUMN_GAP, y: rowY, data: budget }];
    }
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
