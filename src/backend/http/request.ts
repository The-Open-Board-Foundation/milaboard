import { config } from '../config';

export const readJson = async (request: any, maxBytes = config.maxRequestBytes) => {
  const contentLength = Number(request.headers.get('content-length') || 0);
  if (contentLength > maxBytes) return { error: 'Request payload is too large.', status: 413 };
  if (request.body && !/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') || '')) {
    return { error: 'Content-Type must be application/json.', status: 415 };
  }
  try {
    if (!request.body) return { body: null };
    const reader = request.body.getReader();
    const chunks: any[] = [];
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

export const safeDecodeURIComponent = (value: any) => {
  try { return decodeURIComponent(value); } catch { return null; }
};
