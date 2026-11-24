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

function parseEndpoint(source: string, start: number) {
  let index = start;
  let columnAbsolute = false;
  let rowAbsolute = false;
  if (source[index] === '$') {
    columnAbsolute = true;
    index += 1;
  }

  const lettersStart = index;
  while (isLetter(source[index])) index += 1;
  const letters = source.slice(lettersStart, index);
  if (letters && source[index] === '$') {
    rowAbsolute = true;
    index += 1;
  }
  const digitsStart = index;
  while (isDigit(source[index])) index += 1;
  const digits = source.slice(digitsStart, index);

  if (!letters && !digits) return null;
  if (letters && digits) {
    const column = columnNumber(letters);
    const row = Number(digits);
    if (!column || !Number.isSafeInteger(row) || row < 1 || row > MAX_EXCEL_ROWS) return null;
    return { kind: 'cell', column, row, columnAbsolute, rowAbsolute, end: index };
  }
  if (letters) {
    const column = columnNumber(letters);
    if (!column || rowAbsolute) return null;
    return { kind: 'column', column, columnAbsolute, end: index };
  }
  if (columnAbsolute) rowAbsolute = true;
  const row = Number(digits);
  if (!Number.isSafeInteger(row) || row < 1 || row > MAX_EXCEL_ROWS) return null;
  return { kind: 'row', row, rowAbsolute, end: index };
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

function adjustedRange(first: Endpoint, second: Endpoint, axis: Axis, index: number, count: number, operation: Operation) {
  const field = axis === 'row' ? 'row' : 'column';
  if (first[field] === undefined || second[field] === undefined) return [first, second];
  const reverse = first[field] > second[field];
  const lowEndpoint = reverse ? second : first;
  const highEndpoint = reverse ? first : second;
  const low = lowEndpoint[field]! - 1;
  const high = highEndpoint[field]! - 1;

  if (operation === 'insert') {
    if (index <= low) {
      const movedFirst = { ...first, [field]: first[field] + count };
      const movedSecond = { ...second, [field]: second[field] + count };
      return endpointWithinBounds(movedFirst) && endpointWithinBounds(movedSecond) ? [movedFirst, movedSecond] : null;
    }
    if (index <= high) {
      const nextHigh = { ...highEndpoint, [field]: highEndpoint[field]! + count };
      const result = reverse ? [nextHigh, lowEndpoint] : [lowEndpoint, nextHigh];
      return result.every(endpointWithinBounds) ? result : null;
    }
    return [first, second];
  }

  const deletedEnd = index + count;
  if (deletedEnd <= low) {
    const movedFirst = { ...first, [field]: first[field] - count };
    const movedSecond = { ...second, [field]: second[field] - count };
    return endpointWithinBounds(movedFirst) && endpointWithinBounds(movedSecond) ? [movedFirst, movedSecond] : null;
  }
  if (index > high) return [first, second];

  const newLow = low < index ? low : index;
  const newHigh = high >= deletedEnd ? high - count : index - 1;
  if (newLow > newHigh) return null;
  const lowValue = newLow + 1;
  const highValue = newHigh + 1;
  const nextLow = { ...lowEndpoint, [field]: lowValue };
  const nextHigh = { ...highEndpoint, [field]: highValue };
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
function transformFormula(formula: string, transform: (first: Endpoint, second: Endpoint | null) => Endpoint[] | null) {
  if (typeof formula !== 'string' || !formula.startsWith('=')
      || formulaExpressionLength(formula) > MAX_TABLE_FORMULA_LENGTH) return formula;
  let output = '';
  let index = 0;
  let changed = false;

  while (index < formula.length) {
    const character = formula[index];
    if (character === '"') {
      const end = skipQuoted(formula, index, '"', true);
      output += formula.slice(index, end);
      index = end;
      continue;
    }
    if (character === "'") {
      const end = skipQuoted(formula, index, "'", true);
      output += formula.slice(index, end);
      index = end;
      continue;
    }
    if (character === '[') {
      let end = index + 1;
      let depth = 1;
      while (end < formula.length && depth > 0) {
        if (formula[end] === '[') depth += 1;
        else if (formula[end] === ']') depth -= 1;
        end += 1;
      }
      while (end < formula.length && !/[+\-*/^&=<>%,;()\s]/.test(formula[end])) end += 1;
      output += formula.slice(index, end);
      index = end;
      continue;
    }

    const startsReference = character === '$' || isLetter(character) || isDigit(character);
    if (!startsReference) {
      output += character;
      index += 1;
      continue;
    }

    const first = parseEndpoint(formula, index);
    if (!first) {
      const malformedEnd = malformedRangeEnd(formula, index);
      if (malformedEnd !== null) {
        output += formula.slice(index, malformedEnd);
        index = malformedEnd;
        continue;
      }
      output += character;
      index += 1;
      continue;
    }

    if (formula[first.end] === ':') {
      const second = parseEndpoint(formula, first.end + 1);
          if (second && endpointRange(formula, first, second)) {
        if (!hasTokenBoundary(formula, index, second.end)) {
          output += formula.slice(index, second.end);
          index = second.end;
          continue;
        }
        const transformed = transform(first, second);
        if (transformed === null) {
          output += '#REF!';
          changed = true;
        } else {
          const token = `${renderEndpoint(transformed[0])}:${renderEndpoint(transformed[1])}`;
          const original = formula.slice(index, second.end);
          output += token;
          if (token !== original) changed = true;
        }
        index = second.end;
        continue;
      }
      // Do not partially rewrite a malformed range.
      output += formula.slice(index, first.end);
      index = first.end;
      continue;
    }

    const afterReference = formula.slice(first.end);
    const followedByCall = first.kind === 'cell' && /^\s*\(/.test(afterReference);
    if (first.kind === 'cell' && !followedByCall && hasTokenBoundary(formula, index, first.end)) {
      const previous = index > 0 ? formula[index - 1] : '';
      if (previous === '!') {
        output += formula.slice(index, first.end);
        index = first.end;
        continue;
      }
      const transformed = transform(first, null);
      const token = transformed === null ? '#REF!' : renderEndpoint(transformed[0]);
      output += token;
      if (token !== formula.slice(index, first.end)) changed = true;
      index = first.end;
      continue;
    }

    output += formula.slice(index, first.end);
    index = first.end;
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
