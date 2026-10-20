import { serializeBoardDocument } from './boardDocumentExport.js';

self.onmessage = event => {
  const message = event.data;
  if (!message || message.type !== 'serialize') return;
  try {
    const result = serializeBoardDocument(message.documentData, message.format);
    self.postMessage({ type: 'result', result });
  } catch (error) {
    self.postMessage({
      type: 'error',
      message: typeof error?.message === 'string' && error.message
        ? error.message
        : 'Could not prepare this export.'
    });
  }
};
