import { expect, test } from 'bun:test';
import { noteMarkdownToPlainText } from './noteMarkdownPlainText';

test('plain text preserves backslashes in code and unescapes ordinary punctuation', () => {
  const markdown = ['a\\.b `a\\.b`', '```text', 'a\\.b', 'c\\\\d', '```', '\\*literal\\*'].join('\n');
  expect(noteMarkdownToPlainText(markdown)).toBe('a.b a\\.b\na\\.b\nc\\\\d\n*literal*');
});
