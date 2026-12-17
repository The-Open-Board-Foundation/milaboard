// Single API client for all backend calls. Every request goes through here
// so credentials, JSON encoding, and error shape are handled once.
//
// Errors are thrown as ApiError with a `status`. Callers that care about
// auth expiry check `error.status === 401`.

export class ApiError extends Error {
  status: any;
  code: any;
  constructor(status: any, message: any, code: any = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

const request = async (path: string, { method = 'GET', body, serializedBody, signal, keepalive = false, cache, headers = {} }: any = {}) => {
  let response;
  try {
    const requestHeaders = new Headers(headers);
    if ((body !== undefined || serializedBody !== undefined) && !requestHeaders.has('content-type')) {
      requestHeaders.set('Content-Type', 'application/json');
    }
    response = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: requestHeaders,
      body: serializedBody ?? (body !== undefined ? JSON.stringify(body) : undefined),
      signal,
      keepalive,
      ...(cache ? { cache } : {})
    });
  } catch (error: any) {
    if (error?.name === 'AbortError') throw error;
    throw new ApiError(0, 'Cannot reach the server. Please check your connection.');
  }

  const data = await response.json().catch((): any => null);
  if (!response.ok) {
    throw new ApiError(response.status, data?.error || `Request failed (${response.status})`, data?.code || null);
  }
  return data;
};

export const api = {
  get: (path: any, options?: any) => request(path, options),
  post: (path: any, body?: any, options?: any) => request(path, { ...options, method: 'POST', body }),
  put: (path: any, body: any, options?: any) => request(path, { ...options, method: 'PUT', body }),
  patch: (path: any, body: any, options?: any) => request(path, { ...options, method: 'PATCH', body }),
  delete: (path: any, body?: any, options?: any) => request(path, { ...options, method: 'DELETE', body })
};
