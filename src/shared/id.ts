// Shared id generator used by both the frontend (board items, drawings, etc.)
// and the backend (board ids). Plain ESM + Web Crypto so it works unmodified
// under both Vite and Bun.

export const BOARD_ID_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

export const createId = (length = 14) => {
  const result: string[] = [];
  const limit = 256 - (256 % BOARD_ID_ALPHABET.length);
  while (result.length < length) {
    const bytes = new Uint8Array(Math.max(16, length - result.length));
    crypto.getRandomValues(bytes);
    for (const byte of bytes) {
      if (byte < limit) result.push(BOARD_ID_ALPHABET[byte % BOARD_ID_ALPHABET.length]);
      if (result.length === length) break;
    }
  }
  return result.join('');
};
