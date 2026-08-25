export const CLIP_ONLY_INDEX_VARIANT = 'clip-only-v1';
export const OCR_INDEX_VARIANT = 'clip+platform-ocr-v1';
export const OCR_FAILED_INDEX_VARIANT = 'clip+platform-ocr-failed-v1';

const MAX_STORED_OCR_CHARACTERS = 12_000;

export function normalizeExtractedText(value: string): string | null {
  const normalized = value
    .normalize('NFKC')
    .replace(/[\t\f\v ]+/gu, ' ')
    .replace(/\s*\n\s*/gu, '\n')
    .replace(/\n{3,}/gu, '\n\n')
    .trim();
  if (!normalized) return null;
  return normalized.slice(0, MAX_STORED_OCR_CHARACTERS);
}

export function desiredIndexVariant(enableOcr: boolean): string {
  return enableOcr ? OCR_INDEX_VARIANT : CLIP_ONLY_INDEX_VARIANT;
}
