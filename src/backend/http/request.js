import { config } from '../config.js';

export const readJson = async (request, maxBytes = config.maxRequestBytes) => {
  const contentLength = Number(request.headers.get('content-length') || 0);
  if (contentLength > maxBytes) return { error: 'Request payload is too large.', status: 413 };
  try {
    if (!request.body) return { body: null };
    const reader = request.body.getReader();
    const chunks = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        return { error: 'Request payload is too large.', status: 413 };
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return { body: JSON.parse(new TextDecoder().decode(bytes)) };
  } catch {
    return { error: 'Malformed JSON body.', status: 400 };
  }
};

export const safeDecodeURIComponent = (value) => {
  try { return decodeURIComponent(value); } catch { return null; }
};
