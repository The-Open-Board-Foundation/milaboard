import { fetchStockImageFile } from '../stock-images/provider';
import { fetchPublicDocument } from '../link-previews/link-preview.service';
import { expect, test } from 'bun:test';
import { parseCookies } from './cookies';
import { createRateLimiter } from './rateLimit';

test('evicts one old key without clearing active buckets', () => {
  const limiter = createRateLimiter(60_000, 1, 1001);
  for (let i = 0; i < 1001; i++) expect(limiter.isLimited(String(i))).toBe(false);
  expect(limiter.isLimited('new')).toBe(false);
  expect(limiter.isLimited('1000')).toBe(true);
});

test('cookie keys cannot alter the result prototype', () => {
  const cookies = parseCookies('__proto__=value; session=abc');
  expect(Object.getPrototypeOf(cookies)).toBeNull();
  expect(cookies.__proto__).toBe('value');
  expect(cookies.session).toBe('abc');
});

test('rejects private stock image addresses without network access', async () => {
  for (const host of ['[::1]', '169.254.169.254', '10.0.0.1']) {
    await expect(fetchStockImageFile('openverse', `https://${host}/image.jpg`, 1024)).rejects.toThrow();
    await expect(fetchPublicDocument(`https://${host}/image.jpg`, Date.now() + 1000)).rejects.toThrow();
  }
});
