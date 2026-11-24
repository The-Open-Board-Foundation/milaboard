import { expect, test } from 'bun:test';
import { createTableContent } from '../../../shared/domain/tableContent';
import { parseTableDateInput } from '../../../shared/domain/tableDateInput';
import { evaluateTableFormulas } from './tableFormulaEngine';
import { formatTableCellValue } from './tableCellFormatting';

const rich = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

test('evaluates arithmetic and detects a cycle', () => {
  const table = createTableContent({ rows: 1, columns: 2 });
  const row = table.rows[0].id;
  const [a, b] = table.columns.map((column: any) => column.id);
  table.cells[row] = { [a]: { content: rich('=1+2') }, [b]: { content: rich('=A1*2') } };
  expect(evaluateTableFormulas(table)[row][b].value).toBe(6);
  table.cells[row][a] = { content: rich('=B1') };
  expect(evaluateTableFormulas(table)[row][a].error).toBeTruthy();
});

test('formats unknown currency codes and parses ISO dates', () => {
  expect(formatTableCellValue({ type: 'currency', format: { currency: 'ZZZ' } }, 12)).toContain('12.00');
  expect(parseTableDateInput('2026-11-24', '')?.value).toBe('2026-11-24');
});

test('blocks functions that can access indirect or external data', () => {
  const table = createTableContent({ rows: 1, columns: 4 });
  const row = table.rows[0].id;
  const formulas = ['=INDIRECT("A1")', '=OFFSET(A1,1,1)', '=WEBSERVICE("https://example.com")', '=FILTERXML("<x/>","/x")'];
  table.cells[row] = Object.fromEntries(table.columns.map((column: any, index: number) => [column.id, { content: rich(formulas[index]) }]));
  const results = evaluateTableFormulas(table)[row];
  for (const column of table.columns) expect(results[column.id].error).toBeTruthy();
});

test('evaluates ranges and reports circular references', () => {
  const table = createTableContent({ rows: 3, columns: 2 });
  const [a, b] = table.columns.map((column: any) => column.id);
  const rows = table.rows.map((row: any) => row.id);
  table.cells[rows[0]] = { [a]: { content: rich('2') } };
  table.cells[rows[1]] = { [a]: { content: rich('3') } };
  table.cells[rows[2]] = { [a]: { content: rich('4') }, [b]: { content: rich('=SUM(A1:A3)') } };
  expect(evaluateTableFormulas(table)[rows[2]][b].value).toBe(9);
  table.cells[rows[0]][b] = { content: rich('=B2') };
  table.cells[rows[1]] = { [b]: { content: rich('=B1') } };
  expect(evaluateTableFormulas(table)[rows[0]][b].error).toBeTruthy();
  expect(evaluateTableFormulas(table)[rows[1]][b].error).toBeTruthy();
});

test('keeps formula reference visits and result bytes within limits', () => {
  const table = createTableContent({ rows: 1, columns: 70 });
  const row = table.rows[0].id;
  table.cells[row] = Object.fromEntries(table.columns.map((column: any) => [column.id, { content: rich('=REPT("x",16000)') }]));
  const results = evaluateTableFormulas(table)[row];
  expect(Object.values(results).filter((value: any) => value.error).length).toBeGreaterThan(0);

  const wide = createTableContent({ rows: 100, columns: 100 });
  const [a] = wide.columns;
  const rowIds = wide.rows.map((entry: any) => entry.id);
  for (let index = 0; index < 11; index += 1) {
    wide.cells[rowIds[index]] = { [a.id]: { content: rich('=SUM(A1:CV100)') } };
  }
  const visitResults = evaluateTableFormulas(wide);
  expect(Object.values(visitResults).some((cells: any) => Object.values(cells).some((value: any) => value.error))).toBe(true);
});
