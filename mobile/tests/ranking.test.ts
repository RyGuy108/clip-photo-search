import { describe, expect, it } from 'vitest';

import { combinedSearchScore, ftsMatchQuery, lexicalBoost } from '../src/ranking';

describe('lexicalBoost', () => {
  it('rewards exact OCR matches without replacing semantic ranking', () => {
    const boost = lexicalBoost('boarding pass aa123', 'IMG_0042.PNG', 'BOARDING PASS\nAA123');

    expect(boost).toBeGreaterThan(0.1);
    expect(boost).toBeLessThanOrEqual(0.18);
    expect(
      combinedSearchScore(0.31, 'boarding pass aa123', 'IMG.PNG', 'AA123'),
    ).toBeGreaterThan(0.31);
  });

  it('ignores common search words and unrelated text', () => {
    expect(lexicalBoost('a photo of the dog', 'IMG_0042.PNG', 'DINNER RECEIPT')).toBe(0);
  });

  it('can match useful filename text when OCR is disabled', () => {
    expect(lexicalBoost('tax receipt', 'tax-receipt-2026.png', null)).toBeGreaterThan(0);
  });

  it('builds a safe prefix query for the local full-text index', () => {
    expect(ftsMatchQuery('boarding pass AA123')).toBe('"boarding"* OR "pass"* OR "aa123"*');
    expect(ftsMatchQuery('a photo of the')).toBeNull();
  });
});
