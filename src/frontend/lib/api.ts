// Single API client for all backend calls. Every request goes through here
// so credentials, JSON encoding, and error shape are handled once.
//
// Errors are thrown as ApiError with a `status`. Callers that care about
// auth expiry check `error.status === 401`.

export class ApiError extends Error {
  constructor(status, message, code = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

/**
 * @param {string} path
 * @param {{ method?: string, body?: unknown, signal?: AbortSignal, keepalive?: boolean, cache?: RequestCache, headers?: HeadersInit }} [options]
 */
const request = async (path, { method = 'GET', body, signal, keepalive = false, cache, headers = {} } = {}) => {
  let response;
  try {
    const requestHeaders = new Headers(headers);
    if (body !== undefined && !requestHeaders.has('content-type')) {
      requestHeaders.set('Content-Type', 'application/json');
    }
    response = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: requestHeaders,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
      keepalive,
      ...(cache ? { cache } : {})
    });
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Please check your connection.');
  }

  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(response.status, data?.error || `Request failed (${response.status})`, data?.code || null);
  }
  return data;
};

export const api = {
  get: (path, options) => request(path, options),
  post: (path, body, options) => request(path, { ...options, method: 'POST', body }),
  put: (path, body, options) => request(path, { ...options, method: 'PUT', body }),
  patch: (path, body, options) => request(path, { ...options, method: 'PATCH', body }),
  delete: (path, body, options) => request(path, { ...options, method: 'DELETE', body })
};
