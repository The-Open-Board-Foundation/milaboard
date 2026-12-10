const levels = { debug: 10, info: 20, warn: 30, error: 40 } as const;
type Level = keyof typeof levels;
type Context = Record<string, string | number | boolean | null | undefined>;

const configuredLevel = Bun.env.LOG_LEVEL?.toLowerCase();
const threshold = configuredLevel && Object.hasOwn(levels, configuredLevel)
  ? levels[configuredLevel as Level] : levels.info;
const jsonFormat = Bun.env.LOG_FORMAT?.toLowerCase() === 'json';
const configuredTimestamps = Bun.env.LOG_TIMESTAMPS?.toLowerCase() ?? 'auto';
const includeTimestamp = configuredTimestamps !== 'false'
  && (jsonFormat || configuredTimestamps === 'true' || Boolean(process.stderr.isTTY));

function prettyValue(value: Context[string]) {
  if (typeof value !== 'string' || /^[a-zA-Z0-9._:/-]+$/.test(value)) return String(value);
  return JSON.stringify(value);
}

// Messages and fields must come from application text or explicitly safe values.
export function createLogger(scope: string) {
  const write = (level: Level, message: string, context: Context = {}) => {
    if (levels[level] < threshold) return;
    const timestamp = includeTimestamp ? new Date().toISOString() : undefined;
    const prefix = timestamp ? `${timestamp} ` : '';
    const line = jsonFormat
      ? JSON.stringify({ timestamp, level, scope, message, context })
      : [`${prefix}${level.toUpperCase().padEnd(5)} [${scope}] ${message}`,
        ...Object.entries(context).filter(([, value]) => value !== undefined)
          .map(([key, value]) => `${key}=${prettyValue(value)}`)
      ].join(' ');
    // Worker stdout is reserved for machine-readable results.
    console.error(line);
  };
  return {
    debug: (message: string, context?: Context) => write('debug', message, context),
    info: (message: string, context?: Context) => write('info', message, context),
    warn: (message: string, context?: Context) => write('warn', message, context),
    error: (message: string, context?: Context) => write('error', message, context)
  };
}

const errorNames = new Set(['Error', 'TypeError', 'RangeError', 'SyntaxError', 'AbortError',
  'SQLiteError', 'LinkPreviewError', 'IntegrationError', 'StockImageError']);
const errorCodes = new Set(['ENOENT', 'EACCES', 'EPERM', 'ENOSPC', 'EEXIST', 'EADDRINUSE', 'EIO',
  'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'EAUTH', 'ESOCKET',
  'ETLS', 'EENVELOPE', 'EMESSAGE', 'ECONNECTION', 'SQLITE_BUSY', 'SQLITE_LOCKED',
  'SQLITE_CONSTRAINT', 'SQLITE_CORRUPT', 'SQLITE_READONLY', 'SQLITE_CANTOPEN', 'SQLITE_FULL']);

// Only use a caller-supplied diagnostic. Exception messages can contain arbitrary input.
export function formatError(error: unknown, safeMessage: string) {
  const value = error as { name?: unknown; code?: unknown } | null | undefined;
  const name = value?.name;
  const code = value?.code;
  return {
    errorName: typeof name === 'string' && errorNames.has(name) ? name : 'Error',
    errorCode: typeof code === 'string' && errorCodes.has(code) ? code : undefined,
    errorMessage: safeMessage
  };
}

export const elapsedMs = (startedAt: number) => Math.round(performance.now() - startedAt);
