import { BOARD_ITEM_TYPES } from '../../shared/domain/itemTypes';
import { TOOLBAR_PLACEMENTS } from '../../shared/domain/toolbar';
import { getBundledToolbarAction } from './actions/bundledActions';
import type { CardDefinition, CardTool, ToolbarDefinition } from './cardConfiguration';
import type { ResponsiveToolbarEntry } from './responsiveToolbar';

interface RegisteredCreation {
  tool: CardTool;
  toolbar: ToolbarDefinition;
}

export function registerBundledCards(definitions: readonly CardDefinition[]) {
  const remainingTypes = new Set<string>(BOARD_ITEM_TYPES);
  const owners = new Map(TOOLBAR_PLACEMENTS.map(placement => [placement.id as string, placement]));
  const tools = new Map<string, CardTool>();
  const creations = new Map<string, RegisteredCreation>();
  for (const card of definitions) {
    if (!remainingTypes.delete(card.type)) throw new Error(`Invalid or duplicate card definition: ${card.type}.`);
    const tool = card.createTool();
    if (tool.type !== card.type) throw new Error(`The ${card.type} tool declares type ${tool.type}.`);
    tool.component = card.component;
    tool.unsortedComponent = card.unsortedComponent;
    tool.editOnCreate = card.editOnCreate ?? tool.editOnCreate;
    tools.set(card.type, tool);
    for (const toolbar of card.toolbar ?? []) {
      const placement = owners.get(toolbar.id);
      if (placement?.kind !== 'card' || placement.type !== card.type || creations.has(toolbar.id)) {
        throw new Error(`Invalid or duplicate toolbar tile: ${toolbar.id} on ${card.type}.`);
      }
      if (toolbar.id !== card.type && (tools.has(toolbar.id) || remainingTypes.has(toolbar.id))) {
        throw new Error(`The ${toolbar.id} alias would shadow a saved card type.`);
      }
      if (!toolbar.label || !toolbar.icon || (toolbar.id !== card.type && !toolbar.createData)) {
        throw new Error(`The ${toolbar.id} toolbar tile needs a label, icon, and creation data for an alias.`);
      }
      creations.set(toolbar.id, { tool, toolbar });
    }
  }
  if (remainingTypes.size) throw new Error(`Missing card definitions: ${[...remainingTypes].join(', ')}.`);

  const toolbarEntries: ResponsiveToolbarEntry[] = [];
  for (const placement of TOOLBAR_PLACEMENTS) {
    const { id, section } = placement;
    if (placement.kind === 'action') {
      const action = getBundledToolbarAction(id);
      if (!action) throw new Error(`Missing toolbar action: ${id}.`);
      if (action.available) toolbarEntries.push({ id, type: id, section, label: action.label, icon: action.icon, action: id, iconShape: action.iconShape, keepVisible: placement.keepVisible });
      continue;
    }
    const registration = creations.get(id);
    if (!registration) throw new Error(`Missing toolbar tile: ${id}.`);
    const { toolbar } = registration;
    if (toolbar.available === false) continue;
    const { label, icon, activate, accent, bareIcon, iconClass, tileClass } = toolbar;
    toolbarEntries.push({ id, type: id, section, label, icon, activate, accent, bareIcon, iconClass, tileClass, draggable: true, iconShape: placement.iconShape, keepVisible: placement.keepVisible, moreBefore: placement.moreBefore });
  }
  return { tools, creations, toolbarEntries };
}
