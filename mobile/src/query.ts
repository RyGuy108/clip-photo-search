import type { ParsedQuery, SearchFilters } from './types';

const explicitFilter = /\b(after|before|year|type):([^\s]+)/giu;
const yearPhrase = /\b(?:from|in|during)\s+((?:19|20)\d{2})\b/iu;
const screenshotPhrase = /\bscreen[ -]?shots?\b/iu;

export function parseQuery(input: string, base: SearchFilters = {}): ParsedQuery {
  const filters: SearchFilters = { ...base };
  let text = input;

  text = text.replace(explicitFilter, (_, rawKey: string, rawValue: string) => {
    const key = rawKey.toLowerCase();
    const value = rawValue.toLowerCase();
    if (key === 'after') filters.capturedAfter = parseDate(value);
    if (key === 'before') filters.capturedBefore = parseDate(value);
    if (key === 'year') applyYear(filters, Number(value));
    if (key === 'type' && (value === 'screenshot' || value === 'screenshots')) {
      filters.screenshotsOnly = true;
    }
    return ' ';
  });

  const yearMatch = text.match(yearPhrase);
  if (yearMatch?.[1]) {
    applyYear(filters, Number(yearMatch[1]));
    text = text.replace(yearMatch[0], ' ');
  }
  if (screenshotPhrase.test(text)) {
    filters.screenshotsOnly = true;
    text = text.replace(screenshotPhrase, ' ');
  }

  return { text: text.trim().replace(/\s+/gu, ' ') || 'a photo', filters };
}

function applyYear(filters: SearchFilters, year: number): void {
  if (!Number.isInteger(year) || year < 1900 || year > 2100) {
    throw new Error(`Unsupported year: ${year}`);
  }
  filters.capturedAfter = Date.UTC(year, 0, 1);
  filters.capturedBefore = Date.UTC(year + 1, 0, 1);
}

function parseDate(value: string): number {
  const timestamp = Date.parse(`${value}T00:00:00Z`);
  if (Number.isNaN(timestamp)) throw new Error(`Invalid date: ${value}`);
  return timestamp;
}
