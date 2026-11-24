const OPEN_QUOTES = new Set<string | undefined>(['"', "'", '‘', '’', '‚', '‛', '“', '”', '„', '‟', '‹', '›', '«', '»', '「', '『', '﹁', '﹃', '｢', '＂', '＇']);
const CLOSE_QUOTES = new Set<string | undefined>(['"', "'", '‘', '’', '“', '”', '‹', '›', '«', '»', '」', '』', '﹂', '﹄', '｣', '＂', '＇']);

export const hasAuthoredQuoteMarks = (firstText: string, lastText: string) => (
  OPEN_QUOTES.has(firstText.trimStart()[0]) && CLOSE_QUOTES.has(lastText.trimEnd().at(-1))
);
