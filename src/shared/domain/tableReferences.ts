import { MAX_TABLE_FORMULA_LENGTH } from './tableFormulaLimits';

const MAX_EXCEL_ROWS = 1_048_576;
const MAX_EXCEL_COLUMNS = 16_384;
const IDENTIFIER_CHAR = /[A-Za-z0-9_.]/;

type Endpoint = { kind: string; column?: number; row?: number; columnAbsolute?: boolean; rowAbsolute?: boolean; end: number };
type Axis = 'row' | 'column';
type Operation = 'insert' | 'delete';

const isLetter = (value: string | undefined) => value !== undefined && /[A-Za-z]/.test(value);
const isDigit = (value: string | undefined) => value !== undefined && /[0-9]/.test(value);

function columnNumber(letters: string) {
  let result = 0;
  for (const character of letters.toUpperCase()) {
    result = result * 26 + character.charCodeAt(0) - 64;
    if (result > MAX_EXCEL_COLUMNS) return null;
  }
  return result > 0 ? result : null;
}

function columnLetters(number: number) {
  let value = number;
  let result = '';
  while (value > 0) {
    value -= 1;
    result = String.fromCharCode(65 + (value % 26)) + result;
    value = Math.floor(value / 26);
  }
  return result;
}

const validRowNumber = (row: number) => Number.isSafeInteger(row) && row >= 1 && row <= MAX_EXCEL_ROWS;

function buildColumnEndpoint(column: number | null, columnAbsolute: boolean, rowAbsolute: boolean, end: number) {
  return column && !rowAbsolute ? { kind: 'column', column, columnAbsolute, end } : null;
}

function parseEndpoint(source: string, start: number) {
  let index = start;
  const columnAbsolute = source[index] === '$';
  if (columnAbsolute) index += 1;

  const lettersStart = index;
  while (isLetter(source[index])) index += 1;
  const letters = source.slice(lettersStart, index);
  const rowAbsolute = Boolean(letters) && source[index] === '$';
  if (rowAbsolute) index += 1;
  const digitsStart = index;
  while (isDigit(source[index])) index += 1;
  const digits = source.slice(digitsStart, index);

  const column = letters ? columnNumber(letters) : null;
  if (letters && !column) return null;
  if (!digits) return buildColumnEndpoint(column, columnAbsolute, rowAbsolute, index);
  const row = Number(digits);
  if (!validRowNumber(row)) return null;
  if (column) return { kind: 'cell', column, row, columnAbsolute, rowAbsolute, end: index };
  return { kind: 'row', row, rowAbsolute: columnAbsolute, end: index };
}

function renderEndpoint(endpoint: Endpoint) {
  const columnPrefix = endpoint.columnAbsolute ? '$' : '';
  const rowPrefix = endpoint.rowAbsolute ? '$' : '';
  if (endpoint.kind === 'column') return `${columnPrefix}${columnLetters(endpoint.column!)}`;
  if (endpoint.kind === 'row') return `${rowPrefix}${endpoint.row}`;
  return `${columnPrefix}${columnLetters(endpoint.column!)}${rowPrefix}${endpoint.row}`;
}

function hasTokenBoundary(source: string, start: number, end: number) {
  const before = start > 0 ? source[start - 1] : '';
  const after = source[end] || '';
  return !IDENTIFIER_CHAR.test(before) && before !== '!' && !IDENTIFIER_CHAR.test(after) && after !== '!' && after !== '(';
}

function endpointRange(source: string, first: Endpoint, second: Endpoint | null) {
  return first && second && first.kind === second.kind;
}

function malformedRangeEnd(source: string, start: number) {
  const rest = source.slice(start);
  const patterns = [
    /^\$?[A-Za-z]{1,5}\$?[0-9]+:\$?[A-Za-z]{1,5}\$?[0-9]+/,
    /^\$?[A-Za-z]{1,5}:\$?[A-Za-z]{1,5}/,
    /^\$?[0-9]+:\$?[0-9]+/,
  ];
  for (const pattern of patterns) {
    const match = rest.match(pattern);
    if (match) return start + match[0].length;
  }
  return null;
}

function shiftedEndpoint(endpoint: Endpoint, rowDelta: number, colDelta: number) {
  const next = { ...endpoint };
  if (endpoint.kind === 'cell' || endpoint.kind === 'column') {
    if (!endpoint.columnAbsolute) next.column = endpoint.column! + colDelta;
  }
  if (endpoint.kind === 'cell' || endpoint.kind === 'row') {
    if (!endpoint.rowAbsolute) next.row = endpoint.row! + rowDelta;
  }
  if ((next.column !== undefined && (next.column < 1 || next.column > MAX_EXCEL_COLUMNS))
      || (next.row !== undefined && (next.row < 1 || next.row > MAX_EXCEL_ROWS))) return null;
  return next;
}

function adjustedScalar(endpoint: Endpoint, axis: Axis, index: number, count: number, operation: Operation) {
  const field = axis === 'row' ? 'row' : 'column';
  if (endpoint[field] === undefined) return endpoint;
  const position = endpoint[field] - 1;
  if (operation === 'insert') {
    const next = position >= index ? { ...endpoint, [field]: endpoint[field] + count } : endpoint;
    return endpointWithinBounds(next) ? next : null;
  }
  const deletedEnd = index + count;
  if (position >= index && position < deletedEnd) return null;
  const next = position >= deletedEnd ? { ...endpoint, [field]: endpoint[field] - count } : endpoint;
  return endpointWithinBounds(next) ? next : null;
}

function endpointWithinBounds(endpoint: Endpoint) {
  return (endpoint.column === undefined || endpoint.column >= 1 && endpoint.column <= MAX_EXCEL_COLUMNS)
    && (endpoint.row === undefined || endpoint.row >= 1 && endpoint.row <= MAX_EXCEL_ROWS);
}

function resizedRangeBounds(low: number, high: number, index: number, count: number, operation: Operation) {
  if (operation === 'insert') {
    if (index <= low) return [low + count, high + count];
    return [low, index <= high ? high + count : high];
  }
  const deletedEnd = index + count;
  if (deletedEnd <= low) return [low - count, high - count];
  if (index > high) return [low, high];
  const newLow = Math.min(low, index);
  const newHigh = high >= deletedEnd ? high - count : index - 1;
  return newLow <= newHigh ? [newLow, newHigh] : null;
}

function adjustedRange(first: Endpoint, second: Endpoint, axis: Axis, index: number, count: number, operation: Operation) {
  const field = axis === 'row' ? 'row' : 'column';
  if (first[field] === undefined || second[field] === undefined) return [first, second];
  const reverse = first[field] > second[field];
  const lowEndpoint = reverse ? second : first;
  const highEndpoint = reverse ? first : second;
  const low = lowEndpoint[field]! - 1;
  const high = highEndpoint[field]! - 1;

  const bounds = resizedRangeBounds(low, high, index, count, operation);
  if (!bounds) return null;
  const [newLow, newHigh] = bounds;
  const nextLow = { ...lowEndpoint, [field]: newLow + 1 };
  const nextHigh = { ...highEndpoint, [field]: newHigh + 1 };
  const result = reverse ? [nextHigh, nextLow] : [nextLow, nextHigh];
  return result.every(endpointWithinBounds) ? result : null;
}

function skipQuoted(source: string, start: number, quote: string, doubledQuote: boolean) {
  let index = start + 1;
  while (index < source.length) {
    if (source[index] === quote) {
      if (doubledQuote && source[index + 1] === quote) {
        index += 2;
        continue;
      }
      return index + 1;
    }
    index += 1;
  }
  return source.length;
}

function formulaExpressionLength(formula: string) {
  return formula.startsWith('=') ? formula.length - 1 : formula.length;
}

/**
 * Rewrite supported A1 references in a formula. Formulas over the shared length limit,
 * non-formulas, and unsupported sheet-qualified references are returned unchanged.
 * There is no formula evaluation. Invalid translated references become `#REF!`.
 */
type ReferenceTransform = (first: Endpoint, second: Endpoint | null) => Endpoint[] | null;

function skipBracketedReference(formula: string, start: number) {
  let end = start + 1;
  let depth = 1;
  while (end < formula.length && depth > 0) {
    if (formula[end] === '[') depth += 1;
    else if (formula[end] === ']') depth -= 1;
    end += 1;
  }
  while (end < formula.length && !/[+\-*/^&=<>%,;()\s]/.test(formula[end])) end += 1;
  return end;
}

function rewriteRange(formula: string, index: number, first: Endpoint, transform: ReferenceTransform) {
  const second = parseEndpoint(formula, first.end + 1);
  if (!second || !endpointRange(formula, first, second)) return { end: first.end };
  if (!hasTokenBoundary(formula, index, second.end)) return { end: second.end };
  const result = transform(first, second);
  return {
    end: second.end,
    replacement: result === null ? '#REF!' : `${renderEndpoint(result[0])}:${renderEndpoint(result[1])}`,
  };
}

function nextFormulaToken(formula: string, index: number, transform: ReferenceTransform): { end: number; replacement?: string } {
  const character = formula[index];
  if (character === '"' || character === "'") return { end: skipQuoted(formula, index, character, true) };
  if (character === '[') return { end: skipBracketedReference(formula, index) };
  if (character !== '$' && !isLetter(character) && !isDigit(character)) return { end: index + 1 };

  const first = parseEndpoint(formula, index);
  if (!first) return { end: malformedRangeEnd(formula, index) ?? index + 1 };
  if (formula[first.end] === ':') return rewriteRange(formula, index, first, transform);
  if (first.kind !== 'cell' || /^\s*\(/.test(formula.slice(first.end))
      || !hasTokenBoundary(formula, index, first.end) || formula[index - 1] === '!') return { end: first.end };
  const result = transform(first, null);
  return { end: first.end, replacement: result === null ? '#REF!' : renderEndpoint(result[0]) };
}

function transformFormula(formula: string, transform: ReferenceTransform) {
  if (typeof formula !== 'string' || !formula.startsWith('=')
      || formulaExpressionLength(formula) > MAX_TABLE_FORMULA_LENGTH) return formula;
  let output = '';
  let index = 0;
  let changed = false;
  while (index < formula.length) {
    const { end, replacement } = nextFormulaToken(formula, index, transform);
    const original = formula.slice(index, end);
    output += replacement ?? original;
    if (replacement !== undefined && replacement !== original) changed = true;
    index = end;
  }

  if (formulaExpressionLength(output) > MAX_TABLE_FORMULA_LENGTH) {
    throw new RangeError(`Rewritten table formula exceeds the ${MAX_TABLE_FORMULA_LENGTH}-character limit.`);
  }
  return changed ? output : formula;
}

/** Copy a formula while moving only relative A1 reference dimensions. */
export function shiftFormulaReferences(formula: string, { rowDelta = 0, colDelta = 0 }: { rowDelta?: number; colDelta?: number } = {}) {
  if (!Number.isSafeInteger(rowDelta) || !Number.isSafeInteger(colDelta)) return formula;
  return transformFormula(formula, (first, second) => {
    const nextFirst = shiftedEndpoint(first, rowDelta, colDelta);
    if (!nextFirst) return null;
    if (!second) return [nextFirst];
    const nextSecond = shiftedEndpoint(second, rowDelta, colDelta);
    return nextSecond ? [nextFirst, nextSecond] : null;
  });
}

/**
 * Adjust formula references after a structural row or column insertion/deletion.
 * `index` is zero-based. Absolute anchors move with structural edits.
 */
export function adjustFormulaReferences(formula: string, { axis, index, count, operation }: { axis?: Axis; index?: number; count?: number; operation?: Operation } = {}) {
  if (!axis || !operation || index === undefined || count === undefined || !['row', 'column'].includes(axis)
      || !Number.isSafeInteger(index) || index < 0
      || !Number.isSafeInteger(count) || count < 1
      || !['insert', 'delete'].includes(operation)) return formula;

  return transformFormula(formula, (first, second) => {
    if (!second) {
      const next = adjustedScalar(first, axis, index, count, operation);
      return next ? [next] : null;
    }
    const range = adjustedRange(first, second, axis, index, count, operation);
    return range;
  });
}
