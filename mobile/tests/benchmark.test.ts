import { describe, expect, it } from 'vitest';

import { timingSummary } from '../src/metrics';

describe('timingSummary', () => {
  it('computes rounded mean and p95 timings', () => {
    expect(timingSummary([4, 1, 3, 2, 20])).toEqual({
      samples: 5,
      meanMs: 6,
      p95Ms: 20,
    });
  });

  it('describes an empty sample without invented timings', () => {
    expect(timingSummary([])).toEqual({ samples: 0, meanMs: null, p95Ms: null });
  });
});
