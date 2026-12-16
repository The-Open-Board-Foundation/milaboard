// Check that each item type has one registered card definition.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { BOARD_ITEM_TYPES } from '../src/shared/domain/itemTypes';
import { bundledToolbarActions } from '../src/frontend/tools/actions/bundledActions';
import { BUNDLED_ACTION_PLACEMENTS, TOOLBAR_PLACEMENTS, RETIRED_TOOLBAR_ITEM_IDS } from '../src/shared/domain/toolbar';

const toolsDir = 'src/frontend/tools';
const problems: string[] = [];
const itemTypes: readonly string[] = BOARD_ITEM_TYPES;
interface Definition { name: string; type: string; file: string; fields: Map<string, ts.Expression> }
const definitions: Definition[] = [];
const toolbarConstants = new Map<string, ts.Expression>();
const registeredToolbarIds = new Set<string>();
const placementsById = new Map(TOOLBAR_PLACEMENTS.map(placement => [placement.id as string, placement]));

function fieldsOf(expression: ts.ObjectLiteralExpression) {
  return new Map(expression.properties.flatMap(property =>
    ts.isPropertyAssignment(property) && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))
      ? [[property.name.text, property.initializer] as const] : []));
}

function checkToolbar(expression: ts.Expression, owner: Definition) {
  const resolved = ts.isIdentifier(expression) ? toolbarConstants.get(expression.text) : expression;
  const tile = resolved && ts.isAsExpression(resolved) ? resolved.expression : resolved;
  const fields = tile && ts.isObjectLiteralExpression(tile) ? fieldsOf(tile) : null;
  const id = fields?.get('id');
  if (!id || !ts.isStringLiteral(id)) {
    problems.push(`${owner.name} has a toolbar tile without a checkable ID.`);
    return;
  }
  if (registeredToolbarIds.has(id.text)) problems.push(`Multiple toolbar tiles use "${id.text}".`);
  registeredToolbarIds.add(id.text);
  const placement = placementsById.get(id.text);
  if (placement?.kind !== 'card' || placement.type !== owner.type) {
    problems.push(`Toolbar tile "${id.text}" does not target its owner "${owner.type}".`);
  }
  if (!fields?.has('label') || !fields.has('icon')) problems.push(`Toolbar tile "${id.text}" needs a label and icon.`);
  if (id.text !== owner.type && !fields?.has('createData')) problems.push(`Toolbar alias "${id.text}" needs a creation hook.`);
}

function collectConstants(statement: ts.Statement) {
  if (!ts.isVariableStatement(statement)) return;
  for (const declaration of statement.declarationList.declarations) {
    if (ts.isIdentifier(declaration.name) && declaration.initializer) {
      toolbarConstants.set(declaration.name.text, declaration.initializer);
    }
  }
}

for (const folder of readdirSync(toolsDir, { withFileTypes: true })) {
  if (!folder.isDirectory()) continue;
  for (const name of readdirSync(join(toolsDir, folder.name))) {
    if (!/Tool\.tsx?$/.test(name)) continue;
    const file = join(toolsDir, folder.name, name);
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
    for (const statement of source.statements) {
      collectConstants(statement);
      if (!ts.isVariableStatement(statement) || !statement.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword)) continue;
      for (const declaration of statement.declarationList.declarations) {
        if (!ts.isIdentifier(declaration.name) || !declaration.type || !ts.isTypeReferenceNode(declaration.type)
            || declaration.type.typeName.getText(source) !== 'CardDefinition') continue;
        const definitionName = declaration.name.text;
        if (!declaration.initializer || !ts.isObjectLiteralExpression(declaration.initializer)) {
          problems.push(`${definitionName} (${file}) must use an object literal.`);
          continue;
        }
        const fields = new Map<string, ts.Expression>();
        for (const property of declaration.initializer.properties) {
          if (ts.isPropertyAssignment(property) && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))) {
            fields.set(property.name.text, property.initializer);
          } else {
            problems.push(`${definitionName} (${file}) has a field that cannot be checked.`);
          }
        }
        const type = fields.get('type');
        definitions.push({ name: definitionName, type: type && ts.isStringLiteral(type) ? type.text : '', file, fields });
      }
    }
  }
}

for (const type of BOARD_ITEM_TYPES) {
  const matching = definitions.filter(definition => definition.type === type);
  if (matching.length === 0) problems.push(`No CardDefinition for item type "${type}".`);
  if (matching.length > 1) problems.push(`Multiple CardDefinitions for item type "${type}".`);
}
for (const definition of definitions) {
  if (!itemTypes.includes(definition.type)) problems.push(`${definition.name} uses unknown type "${definition.type}".`);
  for (const field of ['sidebar', 'component', 'createTool']) {
    if (!definition.fields.has(field)) problems.push(`${definition.name} (${definition.file}) has no ${field}.`);
  }
  const toolbar = definition.fields.get('toolbar');
  if (toolbar && !ts.isArrayLiteralExpression(toolbar)) {
    problems.push(`${definition.name} must list its toolbar tiles in an array.`);
  } else if (toolbar) {
    for (const tile of toolbar.elements) checkToolbar(tile, definition);
  }
}

const toolbarIds = new Set<string>(RETIRED_TOOLBAR_ITEM_IDS);
for (const placement of TOOLBAR_PLACEMENTS) {
  if (toolbarIds.has(placement.id)) problems.push(`Duplicate toolbar ID "${placement.id}".`);
  toolbarIds.add(placement.id);
  if (placement.kind === 'card' && !itemTypes.includes(placement.type)) {
    problems.push(`Toolbar ID "${placement.id}" targets unknown item type "${placement.type}".`);
  }
}

const registryFile = join(toolsDir, 'registry.tsx');
const registry = ts.createSourceFile(registryFile, readFileSync(registryFile, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const registered = new Set<string>();
for (const statement of registry.statements) {
  collectConstants(statement);
  if (!ts.isVariableStatement(statement)) continue;
  for (const declaration of statement.declarationList.declarations) {
    if (!ts.isIdentifier(declaration.name) || declaration.name.text !== 'cardDefinitions') continue;
    if (!declaration.initializer || !ts.isArrayLiteralExpression(declaration.initializer)) {
      problems.push('cardDefinitions must be an array literal.');
      continue;
    }
    for (const entry of declaration.initializer.elements) {
      if (ts.isIdentifier(entry)) {
        if (registered.has(entry.text)) problems.push(`${entry.text} is listed more than once in the registry.`);
        registered.add(entry.text);
      }
      else problems.push('cardDefinitions contains an entry that cannot be checked.');
    }
  }
}
for (const definition of definitions) {
  if (!registered.has(definition.name)) problems.push(`${definition.name} is not in the registry list.`);
}

const actionPlacementIds = new Set<string>(BUNDLED_ACTION_PLACEMENTS.map(placement => placement.id));
for (const [id, plugin] of Object.entries(bundledToolbarActions)) {
  if (!actionPlacementIds.delete(id)) problems.push(`Bundled action "${id}" has no action placement.`);
  if (registeredToolbarIds.has(id)) problems.push(`Bundled action "${id}" duplicates a toolbar tile.`);
  if (!plugin.label || !plugin.icon || typeof plugin.invoke !== 'function') {
    problems.push(`Bundled action "${id}" needs a label, icon, and invocation handler.`);
  }
  registeredToolbarIds.add(id);
}
for (const id of actionPlacementIds) problems.push(`No bundled action for "${id}".`);
for (const placement of TOOLBAR_PLACEMENTS) {
  if (!registeredToolbarIds.delete(placement.id)) problems.push(`No toolbar tile for "${placement.id}".`);
}
for (const id of registeredToolbarIds) problems.push(`Toolbar tile "${id}" has no placement.`);

if (problems.length) {
  console.error(`Card check failed.\n${problems.join('\n')}`);
  process.exit(1);
}
console.log(`Card check passed (${definitions.length} definitions).`);
