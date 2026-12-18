/*!
 * Adapted from remove-markdown 0.3.0 for the observed Note export format.
 * https://github.com/zuchka/remove-markdown
 *
 * The MIT License (MIT)
 * Copyright (c) 2015 Stian Grytøyr
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

// This is the Note download format, not a general plain-text reader or an HTML
// sanitizer. The reference removes Markdown syntax even inside literal text.
const stripBlockSyntax = (markdown: string) => markdown
  .replace(/^(-\s*?|\*\s*?|_\s*?){3,}\s*$/gm, '')
  .replace(/^([\s\t]*)([*+-]|\d+\.)\s+/gm, '$1')
  .replace(/\n={2,}/g, '\n')
  .replace(/~{3}.*\n/g, '')
  .replace(/~~/g, '')
  .replace(/`{3}.*\n/g, '')
  .replace(/<[^>]*>/g, '')
  .replace(/^[=-]{2,}\s*$/g, '')
  .replace(/\[\^.+?\](: .*?$)?/g, '')
  .replace(/\s{0,2}\[.*?\]: .*?$/g, '')
  .replace(/!\[(.*?)\][[(].*?[\])]/g, '$1')
  .replace(/\[(.*?)\][[(].*?[\])]/g, '$1')
  // Quote separators disappear before soft-break escapes are removed.
  .replace(/\n\s*>\s*/g, '')
  .replace(/\\\n/g, '\n')
  .replace(/^\s{1,2}\[(.*?)\]: (\S+)( ".*?")?\s*$/g, '');

// Process whitespace one line at a time. The original combined heading and
// whitespace expression backtracks heavily on long indented text.
const normalizePlainLines = (value: string) => {
  const result: string[] = [];
  let blankLines = 0;
  let emptyParagraphs = 0;
  for (const original of value.split('\n')) {
    const line = original.replace(/^\s*#{1,6}\s+/, '');
    let end = line.length;
    while (end && /\s/.test(line[end - 1])) end -= 1;
    while (end && line[end - 1] === '#') end -= 1;
    while (end && /\s/.test(line[end - 1])) end -= 1;
    if (!end) {
      blankLines += 1;
      if (original.includes('\u00a0')) emptyParagraphs += 1;
      continue;
    }
    if (result.length) result.push('\n'.repeat(blankLines ? Math.max(2, emptyParagraphs + 1) : 1));
    result.push(line.slice(0, end));
    blankLines = 0;
    emptyParagraphs = 0;
  }
  return result.join('');
};

const stripFormatting = (markdown: string) => normalizePlainLines(stripBlockSyntax(markdown))
  .replace(/([*_]{1,3})(\S.*?\S{0,1})\1/g, '$2')
  .replace(/([*_]{1,3})(\S.*?\S{0,1})\1/g, '$2')
  .replace(/(`{3,})(.*?)\1/gm, '$2')
  .replace(/`(.+?)`/g, '$1');

// Match code before escapes so backslashes inside code remain literal.
const literalSyntax = /^([ \t]*)(`{3,}|~{3,})[^\n]*\n([\s\S]*?)^\1\2[ \t]*$|(`+)(?!`)(.+?)\4(?!`)|\\([\\`*~[\]_+#>.-])|\uE000/gm;

export function noteMarkdownToPlainText(markdown: string) {
  const literals: string[] = [];
  const protectedText = markdown.replace(literalSyntax, (match, indent, fence, block, delimiter, code, char) => {
    const value = fence ? block.replace(/\n$/, '') : code ?? char ?? match;
    literals.push(value);
    return '\uE000' + (literals.length - 1) + '\uE000';
  });
  return stripFormatting(protectedText).replace(/\uE000(\d+)\uE000/g, (_, index) => literals[Number(index)]);
}
