const MAX_LEXICAL_BOOST = 0.18;
const STOP_WORDS = new Set([
  'a',
  'an',
  'and',
  'at',
  'for',
  'from',
  'in',
  'of',
  'on',
  'photo',
  'picture',
  'the',
  'with',
]);

export function lexicalBoost(query: string, filename: string, ocrText: string | null): number {
  const tokens = queryTokens(query);
  if (tokens.length === 0) return 0;

  const normalizedFilename = normalizeForSearch(filename);
  const normalizedOcr = normalizeForSearch(ocrText ?? '');
  const filenameTokens = new Set(queryTokens(normalizedFilename, false));
  const ocrTokens = new Set(queryTokens(normalizedOcr, false));
  let matchedWeight = 0;
  for (const token of tokens) {
    if (filenameTokens.has(token)) matchedWeight += 1;
    else if (ocrTokens.has(token)) matchedWeight += 0.9;
  }

  const phrase = normalizeForSearch(query);
  const phraseBoost =
    phrase.length >= 4 &&
    (normalizedFilename.includes(phrase) || normalizedOcr.includes(phrase))
      ? 0.06
      : 0;
  const coverageBoost = 0.12 * (matchedWeight / tokens.length);
  return Math.min(MAX_LEXICAL_BOOST, coverageBoost + phraseBoost);
}

export function combinedSearchScore(
  semanticScore: number,
  query: string,
  filename: string,
  ocrText: string | null,
): number {
  return semanticScore + lexicalBoost(query, filename, ocrText);
}

export function ftsMatchQuery(value: string): string | null {
  const tokens = queryTokens(value).slice(0, 12);
  if (tokens.length === 0) return null;
  return tokens.map((token) => `"${token}"*`).join(' OR ');
}

function queryTokens(value: string, removeStopWords = true): string[] {
  const tokens = normalizeForSearch(value).match(/[\p{L}\p{N}]{2,}/gu) ?? [];
  return [...new Set(tokens.filter((token) => !removeStopWords || !STOP_WORDS.has(token)))];
}

function normalizeForSearch(value: string): string {
  return value.normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}
