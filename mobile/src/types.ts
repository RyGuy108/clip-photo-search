export type PhotoRecord = {
  assetId: string;
  uri: string;
  filename: string;
  width: number;
  height: number;
  creationTime: number | null;
  modificationTime: number | null;
  latitude: number | null;
  longitude: number | null;
  isScreenshot: boolean;
  ocrText: string | null;
};

export type SearchFilters = {
  capturedAfter?: number;
  capturedBefore?: number;
  screenshotsOnly?: boolean;
};

export type ParsedQuery = {
  text: string;
  filters: SearchFilters;
};

export type SearchResult = PhotoRecord & {
  score: number;
};

export type IndexProgress = {
  processed: number;
  total: number;
  failed: number;
  currentFilename?: string;
};

export type PhotoAccess = 'all' | 'limited' | 'none';

export type IndexOptions = {
  downloadCloudAssets?: boolean;
  enableOcr?: boolean;
};

export type IndexSummary = {
  indexed: number;
  removed: number;
  failed: number;
  cloudOnly: number;
  unavailable: number;
  ocrIndexed: number;
  ocrFailed: number;
  access: Exclude<PhotoAccess, 'none'>;
};

export type BackgroundBatchSummary = {
  scanned: number;
  indexed: number;
  failed: number;
  cloudOnly: number;
  unavailable: number;
  ocrIndexed: number;
  ocrFailed: number;
  expired: boolean;
  nextOffset: number;
};

export type KnownIndexState = {
  modificationTime: number | null;
  indexVariant: string;
};
