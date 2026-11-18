import FormulaParser from 'fast-formula-parser';
import {
  MAX_TABLE_CELL_TEXT_BYTES,
  MAX_TABLE_CELLS,
  validateTableContent
} from '../../../shared/domain/tableContent.js';
import { getNoteText } from '../../../shared/domain/noteContent.js';
import { MAX_TABLE_FORMULA_LENGTH } from '../../../shared/domain/tableFormulaLimits.js';
import { getTableCellRawValue } from './tableCellValues.js';

export { MAX_TABLE_FORMULA_LENGTH };
export const MAX_TABLE_FORMULA_DEPTH = 100;
export const MAX_TABLE_FORMULA_REFERENCE_VISITS = 100_000;
export const MAX_TABLE_FORMULA_RESULT_BYTES = 1_000_000;
export const MAX_TABLE_FORMULA_RESULT_TEXT_BYTES = MAX_TABLE_CELL_TEXT_BYTES;

const TABLE_SHEET = '__milaboard_table__';
const CYCLE_ERROR = '#CYCLE!';
const LIMIT_ERROR = '#LIMIT!';
const INVALID_ERROR = '#ERROR!';
const VALUE_ERROR = '#VALUE!';
const REF_ERROR = '#REF!';
const NUMBER_ERROR = '#NUM!';
const CELL_KEY_SEPARATOR = '\u0000';
const isFormulaError = value => value instanceof FormulaParser.FormulaError;
const errorValue = code => new FormulaParser.FormulaError(code);
const utf8Size = value => new TextEncoder().encode(value).byteLength;

const cellKey = (rowId, columnId) => `${rowId}${CELL_KEY_SEPARATOR}${columnId}`;
const resultError = code => ({ value: null, error: code });

const isDirectDateFormula = formula => {
  const match = /^\s*DATE\s*\(/i.exec(formula);
  if (!match) return false;
  const openIndex = formula.indexOf('(', match.index);
  let depth = 0;
  let inString = false;
  for (let index = openIndex; index < formula.length; index += 1) {
    const character = formula[index];
    if (character === '"') {
      if (inString && formula[index + 1] === '"') {
        index += 1;
        continue;
      }
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (character === '(') depth += 1;
    else if (character === ')') {
      depth -= 1;
      if (depth === 0) return formula.slice(index + 1).trim() === '';
    }
  }
  return false;
};

const removeFormulaStringLiterals = formula => {
  let output = '';
  for (let index = 0; index < formula.length; index += 1) {
    if (formula[index] !== '"') {
      output += formula[index];
      continue;
    }
    output += ' ';
    index += 1;
    while (index < formula.length) {
      if (formula[index] !== '"') {
        index += 1;
        continue;
      }
      if (formula[index + 1] === '"') {
        index += 2;
        continue;
      }
      break;
    }
  }
  return output;
};

const prohibitedFormulaError = formula => {
  const outsideStrings = removeFormulaStringLiterals(formula);
  if (outsideStrings.includes('[') || outsideStrings.includes(']')) return REF_ERROR;
  if (/(?:^|[^A-Z0-9_.])(?:INDIRECT|OFFSET|WEBSERVICE|FILTERXML)\s*\(/i.test(outsideStrings)) return '#NAME?';

  let depth = 0;
  for (const character of outsideStrings) {
    if (character === '(') {
      depth += 1;
      if (depth > MAX_TABLE_FORMULA_DEPTH) return LIMIT_ERROR;
    } else if (character === ')') depth = Math.max(0, depth - 1);
  }
  return null;
};

const acceptErrorFunctionResult = argument => (
  argument?.isCellRef && argument.value == null
    ? 0
    : FormulaParser.FormulaHelpers.accept(argument)
);

const makeParserFunctions = () => ({
  IFERROR: (value, valueIfError) => {
    const selected = value?.value instanceof FormulaParser.FormulaError ? valueIfError : value;
    return acceptErrorFunctionResult(selected);
  },
  IFNA: function (value, valueIfNa) {
    if (arguments.length > 2) throw FormulaParser.FormulaError.TOO_MANY_ARGS('IFNA');
    const selected = FormulaParser.FormulaError.NA.equals(value?.value) ? valueIfNa : value;
    return acceptErrorFunctionResult(selected);
  },
  REPT: (text, count) => {
    try {
      const value = FormulaParser.FormulaHelpers.accept(text, FormulaParser.Types.STRING);
      const number = FormulaParser.FormulaHelpers.accept(count, FormulaParser.Types.NUMBER);
      if (!Number.isFinite(number) || number < 0) return errorValue(VALUE_ERROR);
      const times = Math.floor(number);
      if (times * utf8Size(value) > MAX_TABLE_FORMULA_RESULT_TEXT_BYTES) return errorValue(LIMIT_ERROR);
      return value.repeat(times);
    } catch {
      return errorValue(VALUE_ERROR);
    }
  },
  MUNIT: dimension => {
    try {
      const size = FormulaParser.FormulaHelpers.accept(dimension, FormulaParser.Types.NUMBER);
      if (!Number.isSafeInteger(size) || size < 1 || size > 100) return errorValue(LIMIT_ERROR);
      return Array.from({ length: size }, (_, row) => Array.from({ length: size }, (_, column) => row === column ? 1 : 0));
    } catch {
      return errorValue(VALUE_ERROR);
    }
  },
  WEBSERVICE: () => errorValue('#NAME?'),
  FILTERXML: () => errorValue('#NAME?')
});

const getRangeBounds = (reference, rowCount, columnCount) => {
  if (reference?.row != null && reference?.col != null) {
    return { startRow: reference.row, endRow: reference.row, startColumn: reference.col, endColumn: reference.col };
  }
  const from = reference?.from;
  const to = reference?.to;
  if (!from || !to) return null;
  return {
    startRow: from.row == null ? 1 : Math.min(from.row, to.row),
    endRow: from.row == null ? rowCount : Math.max(from.row, to.row),
    startColumn: from.col == null ? 1 : Math.min(from.col, to.col),
    endColumn: from.col == null ? columnCount : Math.max(from.col, to.col)
  };
};

const getSheetError = refs => refs.some(reference => reference.sheet && reference.sheet !== TABLE_SHEET);

const boundedReferenceCells = (refs, rowCount, columnCount, visitState, onCell) => {
  for (const reference of refs) {
    const bounds = getRangeBounds(reference, rowCount, columnCount);
    if (!bounds) return REF_ERROR;
    const startRow = Math.max(1, bounds.startRow);
    const endRow = Math.min(rowCount, bounds.endRow);
    const startColumn = Math.max(1, bounds.startColumn);
    const endColumn = Math.min(columnCount, bounds.endColumn);
    for (let row = startRow; row <= endRow; row += 1) {
      for (let column = startColumn; column <= endColumn; column += 1) {
        visitState.count += 1;
        if (visitState.count > MAX_TABLE_FORMULA_REFERENCE_VISITS) return LIMIT_ERROR;
        const error = onCell(row, column);
        if (error) return error;
      }
    }
  }
  return null;
};

const indexTable = table => {
  const rowIndex = new Map(table.rows.map((row, index) => [index + 1, row.id]));
  const columnIndex = new Map(table.columns.map((column, index) => [index + 1, column.id]));
  const formulas = new Map();
  const values = new Map();
  for (let row = 1; row <= table.rows.length; row += 1) {
    const rowId = rowIndex.get(row);
    for (let column = 1; column <= table.columns.length; column += 1) {
      const columnId = columnIndex.get(column);
      const cell = table.cells?.[rowId]?.[columnId] || {};
      const key = cellKey(rowId, columnId);
      const text = cell.content ? getNoteText({ content: cell.content }) : '';
      if ((cell.type || 'auto') !== 'text' && text.startsWith('=')) {
        const formula = text.slice(1);
        const prohibited = prohibitedFormulaError(formula);
        formulas.set(key, {
          rowId, columnId, row, column, formula, dependencies: [], error: prohibited,
          inferredType: isDirectDateFormula(formula) ? 'datetime' : null
        });
      } else {
        const decoded = getTableCellRawValue(cell);
        values.set(key, decoded.error ? errorValue(decoded.error) : decoded.value);
      }
    }
  }
  return { rowIndex, columnIndex, formulas, values };
};

/** Evaluate bounded formulas in one canonical table. Only formula cells appear in the result. */
export const evaluateTableFormulas = table => {
  const validationError = validateTableContent(table);
  if (validationError) throw new TypeError(validationError);
  if (table.rows.length * table.columns.length > MAX_TABLE_CELLS) throw new RangeError('Table formula matrix is too large.');

  const { rowIndex, columnIndex, formulas, values } = indexTable(table);
  const rowIds = table.rows.map(row => row.id);
  const columnIds = table.columns.map(column => column.id);
  const formulaKeysByAddress = new Map();
  for (const [key, formula] of formulas) formulaKeysByAddress.set(`${formula.row}:${formula.column}`, key);

  const dependencyParser = new FormulaParser.DepParser({ onVariable: () => null });
  const referenceBudget = { count: 0 };
  for (const [key, entry] of formulas) {
    if (entry.error) continue;
    if (!entry.formula || entry.formula.length > MAX_TABLE_FORMULA_LENGTH) {
      entry.error = LIMIT_ERROR;
      continue;
    }
    try {
      const references = dependencyParser.parse(entry.formula, { row: entry.row, col: entry.column, sheet: TABLE_SHEET });
      if (getSheetError(references)) {
        entry.error = REF_ERROR;
        continue;
      }
      const dependencyKeys = new Set();
      const error = boundedReferenceCells(references, rowIds.length, columnIds.length, referenceBudget, (row, column) => {
        const dependency = formulaKeysByAddress.get(`${row}:${column}`);
        if (dependency) dependencyKeys.add(dependency);
        return null;
      });
      if (error) entry.error = error;
      else entry.dependencies = [...dependencyKeys];
    } catch {
      entry.error = INVALID_ERROR;
    }
    formulas.set(key, entry);
  }

  const state = new Map();
  const stack = [];
  const results = Object.create(null);
  let totalResultBytes = 0;

  const setError = (key, code) => {
    const entry = formulas.get(key);
    if (entry) entry.error = code;
    state.set(key, 2);
    const value = errorValue(code);
    values.set(key, value);
    results[entry.rowId] ||= Object.create(null);
    results[entry.rowId][entry.columnId] = resultError(code);
  };

  const readPosition = (row, column) => {
    if (!Number.isSafeInteger(row) || !Number.isSafeInteger(column)) return null;
    const rowId = rowIndex.get(row);
    const columnId = columnIndex.get(column);
    return rowId && columnId ? values.get(cellKey(rowId, columnId)) ?? null : null;
  };

  const parser = new FormulaParser({
    functions: makeParserFunctions(),
    onCell: ({ row, col }) => readPosition(row, col),
    onRange: reference => {
      const bounds = getRangeBounds(reference, rowIds.length, columnIds.length);
      if (!bounds) return [[null]];
      const startRow = Math.max(1, bounds.startRow);
      const endRow = Math.min(rowIds.length, bounds.endRow);
      const startColumn = Math.max(1, bounds.startColumn);
      const endColumn = Math.min(columnIds.length, bounds.endColumn);
      if (startRow > endRow || startColumn > endColumn) return [[null]];
      return Array.from({ length: endRow - startRow + 1 }, (_, rowOffset) => (
        Array.from({ length: endColumn - startColumn + 1 }, (_, columnOffset) => (
          readPosition(startRow + rowOffset, startColumn + columnOffset)
        ))
      ));
    }
  });

  const evaluate = (key, depth) => {
    const entry = formulas.get(key);
    if (!entry) return values.get(key) ?? null;
    if (state.get(key) === 2) return values.get(key);
    if (entry.error) {
      state.set(key, 2);
      setError(key, entry.error);
      return values.get(key);
    }
    if (state.get(key) === 1) {
      const cycleStart = stack.lastIndexOf(key);
      for (const cycleKey of stack.slice(Math.max(0, cycleStart))) setError(cycleKey, CYCLE_ERROR);
      setError(key, CYCLE_ERROR);
      return values.get(key);
    }
    if (depth > MAX_TABLE_FORMULA_DEPTH) {
      state.set(key, 2);
      setError(key, LIMIT_ERROR);
      return values.get(key);
    }

    state.set(key, 1);
    stack.push(key);
    for (const dependency of entry.dependencies) evaluate(dependency, depth + 1);
    stack.pop();
    if (entry.error === CYCLE_ERROR || state.get(key) === 2) return values.get(key);

    try {
      const result = parser.parse(entry.formula, { row: entry.row, col: entry.column, sheet: TABLE_SHEET });
      if (isFormulaError(result)) {
        setError(key, result.error || INVALID_ERROR);
        state.set(key, 2);
        return values.get(key);
      }
      if (Array.isArray(result) || result !== null && typeof result === 'object') {
        setError(key, VALUE_ERROR);
        state.set(key, 2);
        return values.get(key);
      }
      if (typeof result === 'number' && !Number.isFinite(result)) {
        setError(key, NUMBER_ERROR);
        state.set(key, 2);
        return values.get(key);
      }
      if (typeof result === 'string') {
        const size = utf8Size(result);
        if (size > MAX_TABLE_FORMULA_RESULT_TEXT_BYTES) {
          setError(key, LIMIT_ERROR);
          state.set(key, 2);
          return values.get(key);
        }
        totalResultBytes += size;
        if (totalResultBytes > MAX_TABLE_FORMULA_RESULT_BYTES) {
          setError(key, LIMIT_ERROR);
          state.set(key, 2);
          return values.get(key);
        }
      }
      values.set(key, result);
      results[entry.rowId] ||= Object.create(null);
      results[entry.rowId][entry.columnId] = {
        value: result ?? null,
        ...(entry.inferredType ? { inferredType: entry.inferredType } : {})
      };
      state.set(key, 2);
      return result;
    } catch (error) {
      const code = typeof error?.details?._error === 'string'
        ? error.details._error
        : typeof error?.error === 'string' ? error.error : INVALID_ERROR;
      setError(key, code);
      state.set(key, 2);
      return values.get(key);
    }
  };

  for (const key of formulas.keys()) evaluate(key, 0);
  return results;
};

