import { recognizeText } from 'expo-ocr-kit';

import { normalizeExtractedText } from './ocrText';

export {
  desiredIndexVariant,
  OCR_FAILED_INDEX_VARIANT,
  OCR_INDEX_VARIANT,
} from './ocrText';

export async function extractTextFromPhoto(uri: string): Promise<string | null> {
  const result = await recognizeText(uri);
  return normalizeExtractedText(result.text);
}
