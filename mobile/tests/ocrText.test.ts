import { describe, expect, it } from 'vitest';

import {
  CLIP_ONLY_INDEX_VARIANT,
  desiredIndexVariant,
  normalizeExtractedText,
  OCR_FAILED_INDEX_VARIANT,
  OCR_INDEX_VARIANT,
} from '../src/ocrText';

describe('OCR text persistence', () => {
  it('normalizes whitespace before storing local OCR text', () => {
    expect(normalizeExtractedText('  BOARDING\t PASS  \n\n\n  AA123  ')).toBe(
      'BOARDING PASS\nAA123',
    );
    expect(normalizeExtractedText('  \n  ')).toBeNull();
  });

  it('changes the index variant when OCR is toggled', () => {
    expect(desiredIndexVariant(false)).toBe(CLIP_ONLY_INDEX_VARIANT);
    expect(desiredIndexVariant(true)).toBe(OCR_INDEX_VARIANT);
    expect(OCR_FAILED_INDEX_VARIANT).not.toBe(OCR_INDEX_VARIANT);
  });
});
