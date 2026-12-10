export class IntegrationError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

type GitHubObject = Record<string, unknown>;

export function fetchGitHubJson(url: string, options?: RequestInit): Promise<GitHubObject>;
export function fetchGitHubJson(url: string, options: RequestInit, array: true): Promise<GitHubObject[]>;
export async function fetchGitHubJson(url: string, options: RequestInit = {}, array = false) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8_000);
  const maxBytes = (array ? 8 * 1024 : 512) * 1024;
  try {
    const response = await fetch(url, { ...options, signal: controller.signal, redirect: 'error' });
    requireGitHubSuccess(response);
    return await readGitHubResponse(response, maxBytes, array);
  } catch (error) {
    if (error instanceof IntegrationError) throw error;
    if (controller.signal.aborted) throw new IntegrationError('GitHub did not respond in time.', 504);
    throw new IntegrationError('GitHub returned an unreadable response or could not be reached.', 502);
  } finally {
    clearTimeout(timeout);
    controller.abort();
  }
}

function isGitHubObject(value: unknown): value is GitHubObject {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function requireGitHubSuccess(response: Response) {
  if (!response.ok) {
    void response.body?.cancel().catch(() => {});
    if (response.status === 401) throw new IntegrationError('GitHub rejected the access token.', 422);
    if (response.status === 429 || response.headers.get('x-ratelimit-remaining') === '0') {
      throw new IntegrationError('GitHub rate limit reached. Try again later.', 429);
    }
    if ([403, 404].includes(response.status)) {
      throw new IntegrationError('GitHub could not find this resource or allow access to it.', response.status);
    }
    throw new IntegrationError('GitHub could not complete the request.', 502);
  }
}

async function readGitHubResponse(response: Response, maxBytes: number, array: boolean) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Empty response');
  const decoder = new TextDecoder();
  let size = 0;
  let data = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) throw new Error('Response too large');
      data += decoder.decode(value, { stream: true });
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
  const result: unknown = JSON.parse(data + decoder.decode());
  if (array && Array.isArray(result) && result.every(isGitHubObject)) return result;
  if (!array && isGitHubObject(result)) return result;
  throw new Error('Invalid response');
}
