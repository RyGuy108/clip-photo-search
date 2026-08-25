import { describe, expect, it } from 'vitest';

import { needsIndexing } from '../src/indexPolicy';

describe('needsIndexing', () => {
  it('skips a photo only when both the file and pipeline match', () => {
    const state = { modificationTime: 1_700_000_000, indexVariant: 'clip-only-v1' };

    expect(needsIndexing(state, 1_700_000_000, 'clip-only-v1')).toBe(false);
    expect(needsIndexing(state, 1_700_000_001, 'clip-only-v1')).toBe(true);
    expect(needsIndexing(state, 1_700_000_000, 'clip+platform-ocr-v1')).toBe(true);
  });

  it('indexes new photos even when their modification time is unavailable', () => {
    expect(needsIndexing(undefined, null, 'clip-only-v1')).toBe(true);
  });

  it('retries OCR failures in foreground refreshes but not background loops', () => {
    const failed = {
      modificationTime: 1_700_000_000,
      indexVariant: 'clip+platform-ocr-failed-v1',
    };

    expect(needsIndexing(failed, 1_700_000_000, 'clip+platform-ocr-v1')).toBe(false);
    expect(needsIndexing(failed, 1_700_000_000, 'clip+platform-ocr-v1', true)).toBe(true);
  });
});
