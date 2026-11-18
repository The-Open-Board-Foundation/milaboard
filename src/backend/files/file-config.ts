export const UPLOAD_TOTAL_TIMEOUT_MS = 10 * 60 * 1000;
export const UPLOAD_IDLE_TIMEOUT_MS = 60 * 1000;

export const parseFileLimit = (raw: any, fallback: any, name: any, minimum: any, maximum: any) => {
  if (raw === undefined || raw === '') return fallback;
  if (!/^(?:0|[1-9]\d*)$/.test(raw)) throw new Error(`${name} must be an integer between ${minimum} and ${maximum}.`);
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new Error(`${name} must be an integer between ${minimum} and ${maximum}.`);
  }
  return value;
};
