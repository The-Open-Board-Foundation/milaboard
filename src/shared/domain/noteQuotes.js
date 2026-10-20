const OPEN_QUOTES = new Set(['"', "'", '‘', '’', '‚', '‛', '“', '”', '„', '‟', '‹', '›', '«', '»', '「', '『', '﹁', '﹃', '｢', '＂', '＇']);
const CLOSE_QUOTES = new Set(['"', "'", '‘', '’', '“', '”', '‹', '›', '«', '»', '」', '』', '﹂', '﹄', '｣', '＂', '＇']);

export const hasAuthoredQuoteMarks = (firstText, lastText) => (
  OPEN_QUOTES.has(firstText.trimStart()[0]) && CLOSE_QUOTES.has(lastText.trimEnd().at(-1))
);
