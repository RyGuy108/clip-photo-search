import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';

import { getMetadataValue, setMetadataValue } from './database';
import {
  retainRecentBackgroundRuns,
  summarizeBackgroundRuns,
  type BackgroundHealth,
} from './backgroundHealth';
import { indexNextBackgroundBatch } from './indexer';
import type { BackgroundBatchSummary } from './types';

const BACKGROUND_INDEX_TASK = 'clip-photo-search-background-index';
const LAST_BACKGROUND_RUN_KEY = 'last_background_run';
const BACKGROUND_RUN_HISTORY_KEY = 'background_run_history';
const BACKGROUND_INDEX_ENABLED_KEY = 'background_index_enabled';
const MAX_BACKGROUND_RUNS = 20;

export type BackgroundRun = BackgroundBatchSummary & {
  startedAt: string;
  finishedAt: string;
  error?: string;
};

export type BackgroundDiagnostics = {
  enabled: boolean;
  available: boolean;
  registered: boolean;
  lastRun: BackgroundRun | null;
  recentRuns: BackgroundRun[];
  health: BackgroundHealth;
};

if (!TaskManager.isTaskDefined(BACKGROUND_INDEX_TASK)) {
  TaskManager.defineTask(BACKGROUND_INDEX_TASK, async () => {
    if (!(await backgroundIndexingEnabled())) {
      return BackgroundTask.BackgroundTaskResult.Success;
    }
    const startedAt = new Date().toISOString();
    let expired = false;
    const expirationListener = expirationHandler(() => {
      expired = true;
    });
    try {
      const summary = await indexNextBackgroundBatch(
        async () => expired || !(await backgroundIndexingEnabled()),
      );
      await recordRun({ ...summary, startedAt, finishedAt: new Date().toISOString() });
      return BackgroundTask.BackgroundTaskResult.Success;
    } catch (error) {
      await recordRun({
        scanned: 0,
        indexed: 0,
        failed: 1,
        cloudOnly: 0,
        unavailable: 0,
        ocrIndexed: 0,
        ocrFailed: 0,
        expired,
        nextOffset: 0,
        startedAt,
        finishedAt: new Date().toISOString(),
        error: safeErrorName(error),
      }).catch(() => undefined);
      return BackgroundTask.BackgroundTaskResult.Failed;
    } finally {
      expirationListener.remove();
    }
  });
}

export async function registerBackgroundIndexing(): Promise<void> {
  const registered = await TaskManager.isTaskRegisteredAsync(BACKGROUND_INDEX_TASK);
  if (!(await backgroundIndexingEnabled())) {
    if (registered) await BackgroundTask.unregisterTaskAsync(BACKGROUND_INDEX_TASK);
    return;
  }
  if (!registered) {
    await BackgroundTask.registerTaskAsync(BACKGROUND_INDEX_TASK, {
      minimumInterval: 15,
    });
  }
}

export async function enableBackgroundIndexing(): Promise<void> {
  await setMetadataValue(BACKGROUND_INDEX_ENABLED_KEY, 'true');
  await registerBackgroundIndexing();
}

export async function disableBackgroundIndexing(): Promise<void> {
  await setMetadataValue(BACKGROUND_INDEX_ENABLED_KEY, 'false');
  await BackgroundTask.unregisterTaskAsync(BACKGROUND_INDEX_TASK).catch(() => undefined);
}

export async function backgroundIndexingEnabled(): Promise<boolean> {
  return (await getMetadataValue(BACKGROUND_INDEX_ENABLED_KEY)) === 'true';
}

export async function backgroundDiagnostics(): Promise<BackgroundDiagnostics> {
  const [enabled, status, registered, rawLastRun, rawHistory] = await Promise.all([
    backgroundIndexingEnabled(),
    BackgroundTask.getStatusAsync(),
    TaskManager.isTaskRegisteredAsync(BACKGROUND_INDEX_TASK),
    getMetadataValue(LAST_BACKGROUND_RUN_KEY),
    getMetadataValue(BACKGROUND_RUN_HISTORY_KEY),
  ]);
  const legacyRun = parseLastRun(rawLastRun);
  const recentRuns = parseRunHistory(rawHistory);
  if (recentRuns.length === 0 && legacyRun) recentRuns.push(legacyRun);
  return {
    enabled,
    available: status === BackgroundTask.BackgroundTaskStatus.Available,
    registered,
    lastRun: recentRuns.at(-1) ?? null,
    recentRuns,
    health: summarizeBackgroundRuns(recentRuns),
  };
}

export async function triggerBackgroundIndexForTesting(): Promise<boolean> {
  return BackgroundTask.triggerTaskWorkerForTestingAsync();
}

async function recordRun(run: BackgroundRun): Promise<void> {
  const [rawHistory, rawLastRun] = await Promise.all([
    getMetadataValue(BACKGROUND_RUN_HISTORY_KEY),
    getMetadataValue(LAST_BACKGROUND_RUN_KEY),
  ]);
  const recentRuns = parseRunHistory(rawHistory);
  const legacyRun = parseLastRun(rawLastRun);
  if (recentRuns.length === 0 && legacyRun) recentRuns.push(legacyRun);
  recentRuns.push(run);
  const retainedRuns = retainRecentBackgroundRuns(recentRuns, MAX_BACKGROUND_RUNS);
  await Promise.all([
    setMetadataValue(LAST_BACKGROUND_RUN_KEY, JSON.stringify(run)),
    setMetadataValue(BACKGROUND_RUN_HISTORY_KEY, JSON.stringify(retainedRuns)),
  ]);
}

function parseLastRun(value: string | null): BackgroundRun | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as unknown;
    return isBackgroundRun(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function parseRunHistory(value: string | null): BackgroundRun[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed)
      ? (parsed.filter(isBackgroundRun) as BackgroundRun[]).slice(-MAX_BACKGROUND_RUNS)
      : [];
  } catch {
    return [];
  }
}

function isBackgroundRun(value: unknown): value is BackgroundRun {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<BackgroundRun>;
  return typeof candidate.startedAt === 'string' && typeof candidate.finishedAt === 'string';
}

function safeErrorName(error: unknown): string {
  if (error instanceof Error && /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/u.test(error.name)) {
    return error.name;
  }
  return 'BackgroundTaskError';
}

function expirationHandler(listener: () => void): { remove: () => void } {
  try {
    return BackgroundTask.addExpirationListener(listener);
  } catch {
    return { remove: () => undefined };
  }
}
