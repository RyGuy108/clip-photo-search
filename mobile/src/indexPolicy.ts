import type { KnownIndexState } from './types';
import { OCR_FAILED_INDEX_VARIANT, OCR_INDEX_VARIANT } from './ocrText';

export function needsIndexing(
  knownState: KnownIndexState | undefined,
  modificationTime: number | null,
  targetVariant: string,
  retryFailedOcr = false,
): boolean {
  if (!knownState || knownState.modificationTime !== modificationTime) return true;
  if (knownState.indexVariant === targetVariant) return false;
  if (
    targetVariant === OCR_INDEX_VARIANT &&
    knownState.indexVariant === OCR_FAILED_INDEX_VARIANT
  ) {
    return retryFailedOcr;
  }
  return true;
}
