import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { getNoteText } from '../../../shared/domain/noteContent';
import { validateTableContent } from '../../../shared/domain/tableContent';
import { createTableFormulaClient } from './tableFormulaClient';

const EMPTY_RESULT_MAP = Object.freeze({});

const hasFormula = (data: any) => Array.isArray(data?.rows) && Array.isArray(data?.columns)
  && data.rows.some((row: any) => data.columns.some((column: any) => {
    const cell = data.cells?.[row?.id]?.[column?.id];
    return cell?.type !== 'text' && (cell?.content ? getNoteText({ content: cell.content }) : '').startsWith('=');
  }));

const collectDirectColumnTables = (items: any) => {
  const targets: any[] = [];
  for (const column of Array.isArray(items) ? items : []) {
    if (column?.type !== 'column') continue;
    for (const table of Array.isArray(column.data?.cards) ? column.data.cards : []) {
      if (table?.type !== 'table' || !table.data || typeof table.data !== 'object') continue;
      let snapshot;
      try { snapshot = JSON.stringify(table.data); } catch { continue; }
      if (typeof snapshot !== 'string' || !snapshot || validateTableContent(table.data) || !hasFormula(table.data)) continue;
      targets.push({ id: table.id, data: table.data, snapshot, key: `${table.id}\u0000${snapshot}` });
    }
  }
  return targets;
};

/** Evaluate formulas in direct Column child Tables for the active canvas query. */
export default function useCanvasSearchFormulaValues({ items, enabled, scopeKey }: any) {
  const targets = useMemo(() => enabled ? collectDirectColumnTables(items) : [], [enabled, items]);
  const targetSignature = targets.map(target => target.key).join('\u0001');
  const identity = enabled ? `${scopeKey || ''}\u0000${targetSignature}` : '';
  const currentIdentityRef = useRef(identity);
  const requestRef = useRef<any>(null);
  const cacheRef = useRef({ scopeKey: '', entries: new Map<any, any>() });
  const targetsRef = useRef(targets);
  const [formulaState, setFormulaState] = useState({ scopeKey: '', entries: new Map<any, any>() });

  useLayoutEffect(() => {
    currentIdentityRef.current = identity;
  }, [identity]);
  useLayoutEffect(() => {
    targetsRef.current = targets;
  }, [targets]);

  useEffect(() => {
    if (!enabled || !scopeKey) {
      cacheRef.current = { scopeKey: '', entries: new Map<any, any>() };
      return undefined;
    }

    if (cacheRef.current.scopeKey !== scopeKey) {
      const entries = new Map<any, any>();
      cacheRef.current = { scopeKey, entries };
    }
    const currentTargets = targetsRef.current;
    const currentKeys = new Set<any>(currentTargets.map(target => target.key));
    let currentEntries = cacheRef.current.entries;
    if ([...currentEntries.keys()].some(key => !currentKeys.has(key))) {
      currentEntries = new Map<any, any>([...currentEntries].filter(([key]) => currentKeys.has(key)));
      cacheRef.current = { scopeKey, entries: currentEntries };
    }
    const missingTargets = currentTargets.filter(target => !currentEntries.has(target.key));
    if (!missingTargets.length) return undefined;

    const request = { identity, active: true };
    requestRef.current = request;
    const client = createTableFormulaClient();
    const isCurrent = () => request.active && requestRef.current === request
      && currentIdentityRef.current === identity;

    void (async () => {
      for (const target of missingTargets) {
        if (!isCurrent()) return;
        try {
          const table = JSON.parse(target.snapshot);
          const values = await client.calculate(table);
          if (!isCurrent()) return;
          const entries = new Map<any, any>(cacheRef.current.entries);
          entries.set(target.key, values);
          cacheRef.current = { scopeKey, entries };
          setFormulaState({ scopeKey, entries });
        } catch {
          if (!isCurrent()) return;
          // Calculation failures do not become searchable text. Continue with
          // other direct-child tables in this board.
        }
      }
    })().finally(() => {
      request.active = false;
      if (requestRef.current === request) requestRef.current = null;
      client.dispose();
    });

    return () => {
      request.active = false;
      if (requestRef.current === request) requestRef.current = null;
      client.cancel();
      client.dispose();
    };
  }, [enabled, identity, scopeKey, targetSignature]);

  return useMemo(() => {
    if (!enabled || formulaState.scopeKey !== scopeKey) return EMPTY_RESULT_MAP;
    const results = Object.create(null);
    for (const target of targets) {
      const values = formulaState.entries.get(target.key);
      if (values) results[target.id] = { data: target.data, values };
    }
    return results;
  }, [enabled, formulaState, scopeKey, targets]);
}
