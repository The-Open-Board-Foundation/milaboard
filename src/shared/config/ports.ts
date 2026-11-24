export const DEFAULT_BACKEND_PORT = 4000;
export const DEFAULT_FRONTEND_PORT = 6452;
export const DEFAULT_ADMIN_PORT = 4001;

export const parsePort = (value: string | undefined, fallback: number, name: string) => {
  if (value === undefined || value === '') return fallback;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`${name} must be an integer from 1 to 65535.`);
  }
  return port;
};
