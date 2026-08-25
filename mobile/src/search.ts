import { prepareForModel, searchPhotos } from './database';
import { loadMobileClip } from './model';
import { parseQuery } from './query';
import type { SearchResult } from './types';

export async function searchLibrary(query: string, limit = 30): Promise<SearchResult[]> {
  const parsed = parseQuery(query);
  const model = await loadMobileClip();
  await prepareForModel(model.modelId);
  const embedding = await model.embedText(parsed.text);
  return searchPhotos(embedding, limit, parsed.filters, parsed.text);
}
