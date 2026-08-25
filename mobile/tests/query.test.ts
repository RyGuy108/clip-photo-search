import { describe, expect, it } from 'vitest';

import { parseQuery } from '../src/query';

describe('parseQuery', () => {
  it('extracts year and screenshot filters', () => {
    const parsed = parseQuery('flight screenshots from 2025');

    expect(parsed.text).toBe('flight');
    expect(parsed.filters.screenshotsOnly).toBe(true);
    expect(parsed.filters.capturedAfter).toBe(Date.UTC(2025, 0, 1));
    expect(parsed.filters.capturedBefore).toBe(Date.UTC(2026, 0, 1));
  });
});

