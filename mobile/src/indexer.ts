import {
  getCheckpoint,
  getMetadataValue,
  knownIndexStates,
  prepareForModel,
  removeMissingPhotos,
  setCheckpoint,
  setMetadataValue,
  upsertPhoto,
} from './database';
import { needsIndexing } from './indexPolicy';
import { photoAssetPage, requestPhotoAccess } from './mediaLibrary';
import { loadMobileClip } from './model';
import {
  desiredIndexVariant,
  extractTextFromPhoto,
  OCR_FAILED_INDEX_VARIANT,
} from './ocr';
import type {
  BackgroundBatchSummary,
  IndexOptions,
  IndexProgress,
  IndexSummary,
} from './types';

const PAGE_SIZE = 25;
const OCR_ENABLED_KEY = 'ocr_enabled';

export async function indexLibrary(
  onProgress?: (progress: IndexProgress) => void,
  options: IndexOptions = {},
): Promise<IndexSummary> {
  const access = await requestPhotoAccess();
  const model = await loadMobileClip();
  await prepareForModel(model.modelId);
  const enableOcr = options.enableOcr ?? (await ocrIndexingEnabled());
  if (options.enableOcr !== undefined) await setOcrIndexingEnabled(enableOcr);
  const targetVariant = desiredIndexVariant(enableOcr);
  const known = await knownIndexStates();
  const seen = new Set<string>();
  let offset = 0;
  let indexed = 0;
  let failed = 0;
  let cloudOnly = 0;
  let unavailable = 0;
  let ocrIndexed = 0;
  let ocrFailed = 0;

  while (true) {
    const page = await photoAssetPage(offset, PAGE_SIZE, {
      downloadCloudAssets: options.downloadCloudAssets,
    });
    page.assetIds.forEach((assetId) => seen.add(assetId));
    cloudOnly += page.cloudOnlyCount;
    unavailable += page.unavailableCount;
    for (const photo of page.photos) {
      const knownState = known.get(photo.assetId);
      if (needsIndexing(knownState, photo.modificationTime, targetVariant, true)) {
        try {
          const embedding = await model.embedImage(photo.uri, photo.width, photo.height);
          let indexedPhoto = photo;
          let persistedVariant = targetVariant;
          if (enableOcr) {
            try {
              indexedPhoto = { ...photo, ocrText: await extractTextFromPhoto(photo.uri) };
              ocrIndexed += 1;
            } catch {
              persistedVariant = OCR_FAILED_INDEX_VARIANT;
              ocrFailed += 1;
            }
          }
          await upsertPhoto(indexedPhoto, embedding, persistedVariant);
          indexed += 1;
        } catch {
          failed += 1;
        }
      }
      onProgress?.({
        processed: offset + page.scannedCount,
        total: page.scannedCount < PAGE_SIZE ? offset + page.scannedCount : 0,
        failed,
        currentFilename: photo.filename,
      });
    }
    offset += page.scannedCount;
    if (page.scannedCount < PAGE_SIZE) break;
  }
  const removed = await removeMissingPhotos(seen);
  await setCheckpoint(0);
  return {
    indexed,
    removed,
    failed,
    cloudOnly,
    unavailable,
    ocrIndexed,
    ocrFailed,
    access,
  };
}

export async function indexNextBackgroundBatch(
  shouldStop: () => boolean | Promise<boolean> = () => false,
): Promise<BackgroundBatchSummary> {
  if (await shouldStop()) return stoppedBackgroundSummary();
  const model = await loadMobileClip();
  await prepareForModel(model.modelId);
  const enableOcr = await ocrIndexingEnabled();
  const targetVariant = desiredIndexVariant(enableOcr);
  const offset = await getCheckpoint();
  const page = await photoAssetPage(offset, 10);
  if (page.scannedCount === 0) {
    await setCheckpoint(0);
    return {
      scanned: 0,
      indexed: 0,
      failed: 0,
      cloudOnly: 0,
      unavailable: 0,
      ocrIndexed: 0,
      ocrFailed: 0,
      expired: false,
      nextOffset: 0,
    };
  }
  const known = await knownIndexStates();
  let indexed = 0;
  let failed = 0;
  let ocrIndexed = 0;
  let ocrFailed = 0;
  let expired = await shouldStop();
  for (const photo of page.photos) {
    if (await shouldStop()) {
      expired = true;
      break;
    }
    const knownState = known.get(photo.assetId);
    if (!needsIndexing(knownState, photo.modificationTime, targetVariant)) {
      continue;
    }
    try {
      const embedding = await model.embedImage(photo.uri, photo.width, photo.height);
      let indexedPhoto = photo;
      let persistedVariant = targetVariant;
      if (enableOcr) {
        try {
          indexedPhoto = { ...photo, ocrText: await extractTextFromPhoto(photo.uri) };
          ocrIndexed += 1;
        } catch {
          persistedVariant = OCR_FAILED_INDEX_VARIANT;
          ocrFailed += 1;
        }
      }
      if (await shouldStop()) {
        expired = true;
        break;
      }
      await upsertPhoto(indexedPhoto, embedding, persistedVariant);
      indexed += 1;
    } catch {
      // Skip assets that are temporarily unavailable or use an unsupported format.
      failed += 1;
    }
  }
  const nextOffset = expired ? offset : page.scannedCount < 10 ? 0 : offset + page.scannedCount;
  await setCheckpoint(nextOffset);
  return {
    scanned: page.scannedCount,
    indexed,
    failed,
    cloudOnly: page.cloudOnlyCount,
    unavailable: page.unavailableCount,
    ocrIndexed,
    ocrFailed,
    expired,
    nextOffset,
  };
}

function stoppedBackgroundSummary(): BackgroundBatchSummary {
  return {
    scanned: 0,
    indexed: 0,
    failed: 0,
    cloudOnly: 0,
    unavailable: 0,
    ocrIndexed: 0,
    ocrFailed: 0,
    expired: true,
    nextOffset: 0,
  };
}

export async function ocrIndexingEnabled(): Promise<boolean> {
  return (await getMetadataValue(OCR_ENABLED_KEY)) === 'true';
}

async function setOcrIndexingEnabled(enabled: boolean): Promise<void> {
  await setMetadataValue(OCR_ENABLED_KEY, String(enabled));
}
