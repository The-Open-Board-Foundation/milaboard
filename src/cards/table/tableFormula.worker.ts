import { evaluateTableFormulas } from './tableFormulaEngine';

self.addEventListener('message', event => {
  const request = event.data;
  if (!request || !Number.isSafeInteger(request.requestId) || request.requestId < 0) return;
  try {
    const results = evaluateTableFormulas(request.table);
    self.postMessage({ requestId: request.requestId, results });
  } catch (error: any) {
    self.postMessage({
      requestId: request.requestId,
      error: typeof error?.message === 'string' ? error.message.slice(0, 240) : 'Table formula evaluation failed.'
    });
  }
});

self.postMessage({ type: 'ready' });
