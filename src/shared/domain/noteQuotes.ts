const OPEN_QUOTES = new Set<any>(['"', "'", '‘', '’', '‚', '‛', '“', '”', '„', '‟', '‹', '›', '«', '»', '「', '『', '﹁', '﹃', '｢', '＂', '＇']);
const CLOSE_QUOTES = new Set<any>(['"', "'", '‘', '’', '“', '”', '‹', '›', '«', '»', '」', '』', '﹂', '﹄', '｣', '＂', '＇']);

export const hasAuthoredQuoteMarks = (firstText: any, lastText: any) => (
  OPEN_QUOTES.has(firstText.trimStart()[0]) && CLOSE_QUOTES.has(lastText.trimEnd().at(-1))
);
