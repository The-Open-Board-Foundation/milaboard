// Shared id generator used by both the frontend (board items, drawings, etc.)
// and the backend (board ids). Plain ESM + Web Crypto so it works unmodified
// under both Vite and Bun.

export const BOARD_ID_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

export const createId = (length = 14) => {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => BOARD_ID_ALPHABET[byte % BOARD_ID_ALPHABET.length]).join('');
};
