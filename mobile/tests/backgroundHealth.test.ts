import { describe, expect, it } from 'vitest';

import {
  retainRecentBackgroundRuns,
  summarizeBackgroundRuns,
  type BackgroundRunRecord,
} from '../src/backgroundHealth';

describe('summarizeBackgroundRuns', () => {
  it('summarizes completed, failed, expired, and partial runs', () => {
    const runs: BackgroundRunRecord[] = [
      run({ indexed: 4, failed: 1, ocrFailed: 0, expired: false }),
      run({ indexed: 2, failed: 0, ocrFailed: 1, expired: true }),
      run({ indexed: 0, failed: 1, ocrFailed: 0, expired: false, error: 'Error' }),
    ];

    const health = summarizeBackgroundRuns(runs);

    expect(health.runsRecorded).toBe(3);
    expect(health.completedRuns).toBe(2);
    expect(health.failedRuns).toBe(1);
    expect(health.expiredRuns).toBe(1);
    expect(health.indexedPhotos).toBe(6);
    expect(health.assetFailures).toBe(3);
    expect(health.meanDurationMs).toBe(1_000);
  });

  it('returns an empty health snapshot before the first run', () => {
    expect(summarizeBackgroundRuns([])).toEqual({
      runsRecorded: 0,
      completedRuns: 0,
      failedRuns: 0,
      expiredRuns: 0,
      indexedPhotos: 0,
      assetFailures: 0,
      lastRunAt: null,
      lastSuccessAt: null,
      meanDurationMs: null,
    });
  });

  it('retains only the newest bounded history', () => {
    expect(retainRecentBackgroundRuns([1, 2, 3, 4], 2)).toEqual([3, 4]);
    expect(() => retainRecentBackgroundRuns([1], 0)).toThrow(/positive/u);
  });
});

function run(overrides: Partial<BackgroundRunRecord>): BackgroundRunRecord {
  return {
    startedAt: '2026-08-25T12:00:00.000Z',
    finishedAt: '2026-08-25T12:00:01.000Z',
    indexed: 0,
    failed: 0,
    ocrFailed: 0,
    expired: false,
    ...overrides,
  };
}
