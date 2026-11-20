// Check that each item type has one registered card definition.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { BOARD_ITEM_TYPES } from '../src/shared/domain/itemTypes';
import { cardCapabilities } from '../src/frontend/tools/cardCapabilities';

const toolsDir = 'src/frontend/tools';
const problems: string[] = [];
const itemTypes: readonly string[] = BOARD_ITEM_TYPES;
interface Definition { name: string; type: string; file: string; fields: Map<string, ts.Expression> }
const definitions: Definition[] = [];

for (const folder of readdirSync(toolsDir, { withFileTypes: true })) {
  if (!folder.isDirectory()) continue;
  for (const name of readdirSync(join(toolsDir, folder.name))) {
    if (!/Tool\.tsx$/.test(name)) continue;
    const file = join(toolsDir, folder.name, name);
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    for (const statement of source.statements) {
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
  const capability = definition.fields.get('capabilities');
  if (Object.hasOwn(cardCapabilities, definition.type)) {
    if (!capability || !ts.isPropertyAccessExpression(capability)
        || !ts.isIdentifier(capability.expression) || capability.expression.text !== 'cardCapabilities'
        || capability.name.text !== definition.type) {
      problems.push(`${definition.name} must use its entry in cardCapabilities.`);
    }
  } else if (capability) {
    problems.push(`${definition.name} has capabilities but no cardCapabilities entry.`);
  }
  const hidden = definition.fields.get('hidden');
  if (hidden && hidden.kind !== ts.SyntaxKind.TrueKeyword && hidden.kind !== ts.SyntaxKind.FalseKeyword) {
    problems.push(`${definition.name} has a hidden value that cannot be checked.`);
  }
  const toolbar = definition.fields.get('toolbar');
  const more = definition.fields.get('moreToolbars');
  if (more && !ts.isArrayLiteralExpression(more)) problems.push(`${definition.name} must list its More tiles in an array.`);
  const hasToolbar = toolbar && toolbar.kind !== ts.SyntaxKind.NullKeyword && !(ts.isIdentifier(toolbar) && toolbar.text === 'undefined');
  const hasMore = more && ts.isArrayLiteralExpression(more) && more.elements.some(entry =>
    entry.kind !== ts.SyntaxKind.NullKeyword && !(ts.isIdentifier(entry) && entry.text === 'undefined'));
  if (hidden?.kind !== ts.SyntaxKind.TrueKeyword && !hasToolbar && !hasMore) {
    problems.push(`${definition.name} is visible but has no toolbar tile.`);
  }
}
for (const type of Object.keys(cardCapabilities)) {
  if (!itemTypes.includes(type)) problems.push(`Capabilities use unknown item type "${type}".`);
}

const registryFile = join(toolsDir, 'registry.tsx');
const registry = ts.createSourceFile(registryFile, readFileSync(registryFile, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const registered = new Set<string>();
for (const statement of registry.statements) {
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

if (problems.length) {
  console.error(`Card check failed.\n${problems.join('\n')}`);
  process.exit(1);
}
console.log(`Card check passed (${definitions.length} definitions).`);
