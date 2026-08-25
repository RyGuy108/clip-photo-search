import * as Device from 'expo-device';

import { backgroundDiagnostics, type BackgroundDiagnostics } from './background';
import { summarizeBackgroundRuns } from './backgroundHealth';
import { indexedPhotoCount, searchPhotos } from './database';
import { ocrIndexingEnabled } from './indexer';
import { photoAssetPage, requestPhotoAccess } from './mediaLibrary';
import { timingSummary, type TimingSummary } from './metrics';
import { isMobileClipLoaded, loadMobileClip, mobileClipManifest } from './model';
import { extractTextFromPhoto } from './ocr';

const BENCHMARK_QUERIES = [
  'dog on a beach',
  'restaurant receipt',
  'friends at a concert',
  'red car at night',
  'snowy mountain landscape',
];

export type BenchmarkReport = {
  generatedAt: string;
  device: {
    physical: boolean;
    manufacturer: string | null;
    modelName: string | null;
    modelId: string | null;
    osName: string | null;
    osVersion: string | null;
    yearClass: number | null;
    totalMemoryBytes: number | null;
    cpuArchitectures: string[] | null;
  };
  model: {
    id: string;
    textQuantization: string;
    totalBytes: number;
    minimumValidationCosine: number;
  };
  library: {
    indexedPhotos: number;
    sampledPhotos: number;
    skippedCloudPhotos: number;
    unavailablePhotos: number;
    ocrEnabled: boolean;
    ocrSampledPhotos: number;
    ocrFailedPhotos: number;
  };
  background: BackgroundDiagnostics;
  timing: {
    modelWasCached: boolean;
    modelReadyMs: number;
    textEmbedding: TimingSummary;
    imageEmbedding: TimingSummary;
    ocr: TimingSummary;
    vectorSearch: TimingSummary;
  };
};

export async function runBenchmark(imageSampleLimit = 5): Promise<BenchmarkReport> {
  await requestPhotoAccess();
  const manifest = mobileClipManifest();
  const modelWasCached = isMobileClipLoaded();
  const modelStartedAt = performance.now();
  const model = await loadMobileClip();
  const modelReadyMs = performance.now() - modelStartedAt;

  const page = await photoAssetPage(0, imageSampleLimit);
  const imageTimings: number[] = [];
  const ocrTimings: number[] = [];
  const ocrEnabled = await ocrIndexingEnabled();
  let ocrFailedPhotos = 0;
  for (const photo of page.photos) {
    const startedAt = performance.now();
    await model.embedImage(photo.uri, photo.width, photo.height);
    imageTimings.push(performance.now() - startedAt);
    if (ocrEnabled) {
      const ocrStartedAt = performance.now();
      try {
        await extractTextFromPhoto(photo.uri);
        ocrTimings.push(performance.now() - ocrStartedAt);
      } catch {
        ocrFailedPhotos += 1;
      }
    }
  }

  const textTimings: number[] = [];
  let searchEmbedding: Float32Array | undefined;
  for (const query of BENCHMARK_QUERIES) {
    const startedAt = performance.now();
    const embedding = await model.embedText(query);
    textTimings.push(performance.now() - startedAt);
    searchEmbedding ??= embedding;
  }

  const searchTimings: number[] = [];
  const indexedPhotos = await indexedPhotoCount();
  if (searchEmbedding && indexedPhotos > 0) {
    for (let iteration = 0; iteration < 5; iteration += 1) {
      const startedAt = performance.now();
      await searchPhotos(searchEmbedding, 20, {});
      searchTimings.push(performance.now() - startedAt);
    }
  }

  const background = await backgroundDiagnostics().catch(() => ({
    enabled: false,
    available: false,
    registered: false,
    lastRun: null,
    recentRuns: [],
    health: summarizeBackgroundRuns([]),
  }));

  return {
    generatedAt: new Date().toISOString(),
    device: {
      physical: Device.isDevice,
      manufacturer: Device.manufacturer,
      modelName: Device.modelName,
      modelId: Device.modelId ?? null,
      osName: Device.osName,
      osVersion: Device.osVersion,
      yearClass: Device.deviceYearClass,
      totalMemoryBytes: Device.totalMemory,
      cpuArchitectures: Device.supportedCpuArchitectures,
    },
    model: {
      id: manifest.modelId,
      textQuantization: manifest.textQuantization,
      totalBytes:
        manifest.modelFiles.imageEncoder.bytes + manifest.modelFiles.textEncoder.bytes,
      minimumValidationCosine: manifest.validation.minimumTextCosine,
    },
    library: {
      indexedPhotos,
      sampledPhotos: imageTimings.length,
      skippedCloudPhotos: page.cloudOnlyCount,
      unavailablePhotos: page.unavailableCount,
      ocrEnabled,
      ocrSampledPhotos: ocrTimings.length,
      ocrFailedPhotos,
    },
    background,
    timing: {
      modelWasCached,
      modelReadyMs: rounded(modelReadyMs),
      textEmbedding: timingSummary(textTimings),
      imageEmbedding: timingSummary(imageTimings),
      ocr: timingSummary(ocrTimings),
      vectorSearch: timingSummary(searchTimings),
    },
  };
}

function rounded(value: number): number {
  return Math.round(value * 10) / 10;
}
