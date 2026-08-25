export type BackgroundRunRecord = {
  startedAt: string;
  finishedAt: string;
  indexed: number;
  failed: number;
  ocrFailed: number;
  expired: boolean;
  error?: string;
};

export type BackgroundHealth = {
  runsRecorded: number;
  completedRuns: number;
  failedRuns: number;
  expiredRuns: number;
  indexedPhotos: number;
  assetFailures: number;
  lastRunAt: string | null;
  lastSuccessAt: string | null;
  meanDurationMs: number | null;
};

export function summarizeBackgroundRuns(runs: BackgroundRunRecord[]): BackgroundHealth {
  const completed = runs.filter((run) => !run.error);
  const durations = runs
    .map((run) => Date.parse(run.finishedAt) - Date.parse(run.startedAt))
    .filter((duration) => Number.isFinite(duration) && duration >= 0);
  return {
    runsRecorded: runs.length,
    completedRuns: completed.length,
    failedRuns: runs.length - completed.length,
    expiredRuns: runs.filter((run) => run.expired).length,
    indexedPhotos: runs.reduce((total, run) => total + nonNegative(run.indexed), 0),
    assetFailures: runs.reduce(
      (total, run) => total + nonNegative(run.failed) + nonNegative(run.ocrFailed),
      0,
    ),
    lastRunAt: runs.at(-1)?.finishedAt ?? null,
    lastSuccessAt: completed.at(-1)?.finishedAt ?? null,
    meanDurationMs:
      durations.length > 0
        ? Math.round(durations.reduce((total, duration) => total + duration, 0) / durations.length)
        : null,
  };
}

export function retainRecentBackgroundRuns<T>(runs: T[], limit = 20): T[] {
  if (!Number.isInteger(limit) || limit < 1) throw new Error('History limit must be positive');
  return runs.slice(-limit);
}

function nonNegative(value: number): number {
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}
