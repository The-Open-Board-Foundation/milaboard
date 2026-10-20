import { createBoardWordBlob } from './boardWordExport.js';

self.onmessage = event => {
  const message = event.data;
  if (!message || message.type !== 'serialize' || message.format !== 'docx') return;
  createBoardWordBlob(message.documentData).then(result => {
    self.postMessage({ type: 'result', result });
  }).catch(error => {
    self.postMessage({
      type: 'error',
      message: typeof error?.message === 'string' && error.message
        ? error.message
        : 'Could not prepare this export.'
    });
  });
};
