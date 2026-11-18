import { validateTableContent } from '../../../shared/domain/tableContent';

export const TABLE_FORMULA_WORKER_READY_TIMEOUT_MS = 2_000;
export const TABLE_FORMULA_CALCULATION_TIMEOUT_MS = 250;

const makeError = (code: any, message: any) => Object.assign(new Error(message), { code });

/** Create a one-worker client. A timed-out or superseded request terminates its worker. */

export const createTableFormulaClient = ({ workerFactory }: { workerFactory?: () => Worker } = {}) => {
  let workerRecord: any = null;
  let pending: any = null;
  let nextRequestId = 0;
  let disposed = false;

  const terminateWorker: any = (record: any) => {
    if (!record) return;
    if (workerRecord === record) workerRecord = null;
    if (record.readyState === 'pending') {
      record.readyState = 'failed';
      record.rejectReady(makeError('WORKER_STOPPED', 'The formula worker stopped before it was ready.'));
    }
    clearTimeout(record.readyTimer);
    record.worker.onmessage = null;
    record.worker.onerror = null;
    record.worker.onmessageerror = null;
    record.worker.terminate();
  };

  const rejectPending: any = (code: any, message: any, terminate = true) => {
    const request: any = pending;
    if (!request) return;
    pending = null;
    clearTimeout(request.timeout);
    if (terminate) terminateWorker(workerRecord);
    request.reject(makeError(code, message));
  };

  const ensureWorker: any = () => {
    if (disposed) return Promise.reject(makeError('CLIENT_DISPOSED', 'The formula worker is closed.'));
    if (workerRecord) return workerRecord.ready;

    let worker;
    try {
      worker = workerFactory
        ? workerFactory()
        : new Worker(new URL('./tableFormula.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      return Promise.reject(makeError('WORKER_UNAVAILABLE', 'The formula worker could not start.'));
    }

    let resolveReady: any;
    let rejectReady: any;
    const ready = new Promise((resolve, reject) => {
      resolveReady = resolve;
      rejectReady = reject;
    });
    const record = { worker, ready, readyTimer: null as any, readyState: 'pending', rejectReady };
    workerRecord = record;
    record.readyTimer = setTimeout(() => {
      if (workerRecord !== record || record.readyState !== 'pending') return;
      record.readyState = 'failed';
      rejectReady(makeError('WORKER_START_TIMEOUT', 'The formula worker did not start in time.'));
      rejectPending('WORKER_START_TIMEOUT', 'The formula worker did not start in time.');
      terminateWorker(record);
    }, TABLE_FORMULA_WORKER_READY_TIMEOUT_MS);

    worker.onmessage = event => {
      if (workerRecord !== record) return;
      const message = event.data;
      if (record.readyState === 'pending' && message?.type === 'ready') {
        record.readyState = 'ready';
        clearTimeout(record.readyTimer);
        resolveReady();
        return;
      }
      if (!pending || message?.requestId !== pending.requestId) return;
      const request: any = pending;
      pending = null;
      clearTimeout(request.timeout);
      if (typeof message.error === 'string') request.reject(makeError('FORMULA_REQUEST_INVALID', message.error));
      else request.resolve(message.results || Object.create(null));
    };
    worker.onerror = () => {
      if (workerRecord !== record) return;
      record.readyState = 'failed';
      clearTimeout(record.readyTimer);
      const error = makeError('WORKER_FAILED', 'The formula worker failed.');
      rejectReady(error);
      rejectPending(error.code, error.message, false);
      terminateWorker(record);
    };
    worker.onmessageerror = () => {
      if (workerRecord !== record) return;
      rejectPending('WORKER_MESSAGE_FAILED', 'The formula worker returned invalid data.');
      terminateWorker(record);
    };
    return ready;
  };

  const cancel: any = () => {
    if (pending) rejectPending('REQUEST_CANCELLED', 'Formula evaluation was canceled.');
  };

  const calculate: any = (table: any) => {
    if (disposed) return Promise.reject(makeError('CLIENT_DISPOSED', 'The formula worker is closed.'));
    let snapshot;
    try { snapshot = JSON.parse(JSON.stringify(table)); }
    catch { return Promise.reject(makeError('TABLE_INVALID', 'The table formula input is invalid.')); }
    const validationError = validateTableContent(snapshot);
    if (validationError) return Promise.reject(makeError('TABLE_INVALID', validationError));

    if (pending) rejectPending('REQUEST_SUPERSEDED', 'A newer formula request replaced this one.');
    const requestId = ++nextRequestId;
    return new Promise((resolve, reject) => {
      const request = { requestId, resolve, reject, timeout: null as any };
      pending = request;
      void ensureWorker().then(() => {
        if (pending !== request || disposed || !workerRecord) return;
        request.timeout = setTimeout(() => {
          if (pending !== request) return;
          rejectPending('FORMULA_TIMEOUT', 'Formula evaluation exceeded its time limit.');
        }, TABLE_FORMULA_CALCULATION_TIMEOUT_MS);
        try { workerRecord.worker.postMessage({ requestId, table: snapshot }); }
        catch {
          rejectPending('WORKER_SEND_FAILED', 'The table could not be sent to the formula worker.');
        }
      }).catch((error: any) => {
        if (pending !== request) return;
        rejectPending(error?.code || 'WORKER_START_FAILED', error?.message || 'The formula worker could not start.');
      });
    });
  };

  const dispose: any = () => {
    if (disposed) return;
    disposed = true;
    if (pending) rejectPending('CLIENT_DISPOSED', 'The formula worker is closed.');
    terminateWorker(workerRecord);
  };

  return { calculate, cancel, dispose };
};
