import { Resolver } from 'node:dns/promises';
import { isIP } from 'node:net';
import http from 'node:http';
import https from 'node:https';
import { checkServerIdentity } from 'node:tls';
import ipaddr from 'ipaddr.js';
export const MAX_URL_LENGTH = 4096;
const MAX_REDIRECTS = 3;
const MAX_RESPONSE_BYTES = 1024 * 1024;
const MAX_HEADER_BYTES = 16 * 1024;
const DNS_TIMEOUT_MS = 2_000;
export class LinkPreviewError extends Error {
  status: any;
  constructor(status: any, message: any) {
    super(message);
    this.name = 'LinkPreviewError';
    this.status = status;
  }
}

const invalidUrl = () => new LinkPreviewError(400, 'Enter a public HTTP or HTTPS address.');
const fetchFailed = () => new LinkPreviewError(422, 'This link preview could not be loaded.');

export const isPublicAddress = (rawAddress: any) => {
  try {
    const address = ipaddr.process(rawAddress);
    return address.range() === 'unicast';
  } catch {
    return false;
  }
};

const isLoopbackHost = (host: string) => ['localhost', '127.0.0.1', '[::1]'].includes(host);

export const parsePublicUrl = (value: unknown, allowLocalhost = false) => {
  if (typeof value !== 'string' || value.length < 1 || value.length > MAX_URL_LENGTH) throw invalidUrl();
  let parsed;
  try { parsed = new URL(value); } catch { throw invalidUrl(); }
  const local = allowLocalhost && process.env.NODE_ENV !== 'production' && isLoopbackHost(parsed.hostname);
  if (!['http:', 'https:'].includes(parsed.protocol)
      || parsed.username || parsed.password
      || parsed.hostname.length < 1 || parsed.hostname.length > 253
      || parsed.hostname.endsWith('.')
      || parsed.hostname.includes('%')
      || (!local && ['localhost', 'localhost.localdomain'].includes(parsed.hostname.toLowerCase()))
      || /\.(?:localhost|local|internal|test|invalid|example)$/i.test(parsed.hostname)) {
    throw invalidUrl();
  }
  const expectedPort = parsed.protocol === 'https:' ? '443' : '80';
  if (!local && parsed.port && parsed.port !== expectedPort) throw invalidUrl();
  if (parsed.hash) parsed.hash = '';
  return parsed;
};

export const resolvePublicAddresses = async (hostname: any, deadline: any) => {
  const normalizedHost = hostname.startsWith('[') && hostname.endsWith(']')
    ? hostname.slice(1, -1)
    : hostname;
  if (isIP(normalizedHost)) {
    if (!isPublicAddress(normalizedHost)) throw invalidUrl();
    return [normalizedHost];
  }
  if (!normalizedHost.includes('.') || normalizedHost.length > 253) throw invalidUrl();

  const remaining = deadline - Date.now();
  if (remaining <= 0) throw fetchFailed();
  const resolver: Record<string, any> = new Resolver({ timeout: Math.min(DNS_TIMEOUT_MS, remaining), tries: 1 });
  let timer;
  try {
    const resolveFamily = async (method: any) => {
      try { return await resolver[method](normalizedHost); }
      catch (error: any) {
        if (error?.code === 'ENODATA' || error?.code === 'ENOTFOUND') return [];
        throw error;
      }
    };
    const records = await Promise.race([
      Promise.all([resolveFamily('resolve4'), resolveFamily('resolve6')]).then(results => results.flat()),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          resolver.cancel();
          reject(fetchFailed());
        }, Math.max(1, Math.min(DNS_TIMEOUT_MS, remaining)));
      })
    ]);
    const addresses = [...new Set<any>(records as any)];
    if (!addresses.length || addresses.some(address => !isPublicAddress(address))) throw invalidUrl();
    return addresses;
  } finally {
    clearTimeout(timer);
    resolver.cancel();
  }
};

export const remainingTime = (deadline: any) => {
  const remaining = deadline - Date.now();
  if (remaining <= 0) throw fetchFailed();
  return remaining;
};

const requestBody = async (url: any, addresses: any, deadline: any, {
  accept = 'text/html,application/xhtml+xml;q=0.9',
  contentTypes = ['text/html', 'application/xhtml+xml'],
  maxBytes = MAX_RESPONSE_BYTES,
  userAgent = 'Milaboard-LinkPreview/1.0',
  formBody, bodyType = 'application/x-www-form-urlencoded',
  binary = false
}: any = {}) => {
  const requestTimeout = remainingTime(deadline);
  const transport = url.protocol === 'https:' ? https : http;
  const host = url.hostname.startsWith('[') && url.hostname.endsWith(']')
    ? url.hostname.slice(1, -1)
    : url.hostname;
  const isLiteralIp = Boolean(isIP(host));
  const authority = url.host;

  return new Promise((resolve, reject) => {
    let settled = false;
    let response: any;
    let timeout: ReturnType<typeof setTimeout> | undefined; // eslint-disable-line prefer-const
    const fail: any = (error: any) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      response?.destroy();
      request.destroy();
      reject(error instanceof LinkPreviewError ? error : fetchFailed());
    };
    const request = transport.request({
      protocol: url.protocol,
      // Connect to the validated address directly. The URL hostname is kept
      // only for Host and TLS identity, so the socket cannot trigger a second
      // DNS lookup after the public-address check.
      hostname: addresses[0],
      port: url.port || (url.protocol === 'https:' ? 443 : 80),
      path: `${url.pathname || '/'}${url.search}`,
      method: formBody === undefined ? 'GET' : 'POST',
      agent: false,
      servername: isLiteralIp ? undefined : host,
      rejectUnauthorized: true,
      checkServerIdentity: (_servername, certificate) => checkServerIdentity(host, certificate),
      maxHeaderSize: MAX_HEADER_BYTES,
      headers: {
        Host: authority,
        ...(formBody === undefined ? {} : {
          'Content-Type': bodyType,
          'Content-Length': Buffer.byteLength(formBody)
        }),
        Accept: accept,
        'Accept-Encoding': 'identity',
        'User-Agent': userAgent,
        Connection: 'close'
      },
    });
    timeout = setTimeout(() => fail(fetchFailed()), requestTimeout);
    request.on('error', error => {
      clearTimeout(timeout);
      fail(error);
    });
    request.on('response', (incoming) => {
      response = incoming;
      const status = Number(incoming.statusCode || 0);
      if ([301, 302, 303, 307, 308].includes(status)) {
        const location = incoming.headers.location;
        clearTimeout(timeout);
        settled = true;
        incoming.destroy();
        request.destroy();
        resolve({ status, location: typeof location === 'string' && location.length <= MAX_URL_LENGTH ? location : null });
        return;
      }
      if (status < 200 || status >= 300) return fail(fetchFailed());
      const contentType = String(incoming.headers['content-type'] || '').split(';', 1)[0].trim().toLowerCase();
      if (!contentTypes.includes(contentType)) return fail(fetchFailed());
      const contentEncoding = String(incoming.headers['content-encoding'] || 'identity').toLowerCase();
      if (contentEncoding !== 'identity') return fail(fetchFailed());
      const contentLength = Number(incoming.headers['content-length']);
      if (Number.isFinite(contentLength) && contentLength > maxBytes) return fail(binary ? new LinkPreviewError(413, 'Response is too large.') : fetchFailed());

      const chunks: any[] = [];
      let byteCount = 0;
      incoming.on('data', (chunk) => {
        byteCount += chunk.length;
        if (byteCount > maxBytes) return fail(binary ? new LinkPreviewError(413, 'Response is too large.') : fetchFailed());
        chunks.push(chunk);
      });
      incoming.on('end', () => {
        if (settled) return;
        clearTimeout(timeout);
        settled = true;
        const body = Buffer.concat(chunks, byteCount);
        resolve({ status, body: binary ? body : body.toString('utf8'), contentType });
      });
      incoming.on('error', fail);
      incoming.on('aborted', () => fail(fetchFailed()));
    });
    request.end(formBody);
  });
};

export const fetchPublicDocument = async (inputUrl: any, deadline: any, options: Record<string, any> = {}) => {
  const allowLocalhost = options.allowLocalhost === true && process.env.NODE_ENV !== 'production';
  let current = parsePublicUrl(inputUrl, allowLocalhost);
  for (let redirect = 0; redirect <= MAX_REDIRECTS; redirect += 1) {
    if (options.allowedHosts && !options.allowedHosts.has(current.hostname.toLowerCase())) throw fetchFailed();
    const local = allowLocalhost && isLoopbackHost(current.hostname);
    if (options.httpsOnly && !local && current.protocol !== 'https:') throw invalidUrl();
    const addresses = local ? [current.hostname === '[::1]' ? '::1' : '127.0.0.1']
      : await resolvePublicAddresses(current.hostname, deadline);
    const response: any = await requestBody(current, addresses, deadline, options);
    if (response.body !== undefined) return { html: response.body, finalUrl: current, contentType: response.contentType };
    if (options.formBody !== undefined || options.rejectRedirects || redirect === MAX_REDIRECTS || !response.location) throw fetchFailed();
    let next;
    try { next = parsePublicUrl(new URL(response.location, current).href, allowLocalhost); }
    catch { throw invalidUrl(); }
    if (current.protocol === 'https:' && next.protocol !== 'https:') throw invalidUrl();
    if (options.allowedHosts && !options.allowedHosts.has(next.hostname.toLowerCase())) throw fetchFailed();
    current = next;
  }
  throw fetchFailed();
};

export async function fetchPublicJson(inputUrl: string, {
  timeoutMs = 10_000, maxBytes = 64 * 1024, allowLocalhost = false, allowedHosts, formBody, jsonBody, rejectRedirects
}: { timeoutMs?: number; maxBytes?: number; allowLocalhost?: boolean; allowedHosts?: Set<string>; formBody?: string; jsonBody?: Record<string, unknown>; rejectRedirects?: boolean } = {}): Promise<unknown> {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0 || !Number.isSafeInteger(maxBytes) || maxBytes <= 0) {
    throw new RangeError('Invalid request limits.');
  }
  const { html } = await fetchPublicDocument(inputUrl, Date.now() + timeoutMs, {
    httpsOnly: true, formBody: jsonBody ? JSON.stringify(jsonBody) : formBody,
    bodyType: jsonBody ? 'application/json' : undefined, rejectRedirects, allowLocalhost, allowedHosts, maxBytes, userAgent: 'Milaboard/1.0',
    accept: 'application/json, application/jwk-set+json',
    contentTypes: ['application/json', 'application/jwk-set+json']
  });
  return JSON.parse(html);
}
