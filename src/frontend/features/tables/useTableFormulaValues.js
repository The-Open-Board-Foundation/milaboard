import { useEffect, useMemo, useState } from 'react';
import { getNoteText } from '../../../shared/domain/noteContent.js';
import { validateTableContent } from '../../../shared/domain/tableContent.js';
import { createTableFormulaClient } from './tableFormulaClient.js';

const formulaPresence = data => {
  if (!Array.isArray(data?.rows) || !Array.isArray(data?.columns)) return false;
  return data.rows.some(row => data.columns.some(column => {
    if (typeof row?.id !== 'string' || typeof column?.id !== 'string') return false;
    const cell = data.cells?.[row?.id]?.[column?.id];
    return cell?.type !== 'text' && (cell?.content ? getNoteText({ content: cell.content }) : '').startsWith('=');
  }));
};

/** Calculate formula values for read-only and editable table renderers. */
export default function useTableFormulaValues(data, itemId) {
  const snapshot = useMemo(() => {
    try { return JSON.stringify(data); } catch { return ''; }
  }, [data]);
  const [state, setState] = useState({ snapshot: '', values: Object.create(null), error: null, pending: false });
  useEffect(() => {
    let current = true;
    if (!snapshot || validateTableContent(data)) return () => { current = false; };
    let tableSnapshot;
    try { tableSnapshot = JSON.parse(snapshot); }
    catch { return () => { current = false; }; }
    if (!formulaPresence(tableSnapshot)) return () => { current = false; };
    const client = createTableFormulaClient();
    client.calculate(tableSnapshot).then(values => {
      if (current) setState({ snapshot, values, error: null, pending: false });
    }).catch(error => {
      if (current && error?.code !== 'REQUEST_CANCELLED' && error?.code !== 'CLIENT_DISPOSED') {
        setState({ snapshot, values: Object.create(null), error: error?.message || 'Formula calculation failed.', pending: false });
      }
    });
    return () => {
      current = false;
      client.cancel();
      client.dispose();
    };
  }, [data, itemId, snapshot]);
  return state.snapshot === snapshot ? state : { snapshot, values: Object.create(null), error: null, pending: formulaPresence(data) };
}
