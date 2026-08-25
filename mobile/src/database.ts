import * as SQLite from 'expo-sqlite';

import { combinedSearchScore, ftsMatchQuery } from './ranking';
import type { KnownIndexState, PhotoRecord, SearchFilters, SearchResult } from './types';

type PhotoRow = {
  id: number;
  asset_id: string;
  uri: string;
  filename: string;
  width: number;
  height: number;
  creation_time: number | null;
  modification_time: number | null;
  latitude: number | null;
  longitude: number | null;
  is_screenshot: number;
  ocr_text: string | null;
  index_variant: string;
  distance: number;
};

let databasePromise: Promise<SQLite.SQLiteDatabase> | undefined;

export function openPhotoDatabase(): Promise<SQLite.SQLiteDatabase> {
  databasePromise ??= initializeDatabase();
  return databasePromise;
}

async function initializeDatabase(): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync('clip-photo-search.sqlite3');
  const extension = SQLite.bundledExtensions['sqlite-vec'];
  if (!extension) {
    throw new Error('sqlite-vec is not bundled. Rebuild the development client after expo prebuild.');
  }
  await db.loadExtensionAsync(extension.libPath, extension.entryPoint);
  await db.execAsync(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS metadata (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS photos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      asset_id TEXT NOT NULL UNIQUE,
      uri TEXT NOT NULL,
      filename TEXT NOT NULL,
      width INTEGER NOT NULL,
      height INTEGER NOT NULL,
      creation_time INTEGER,
      modification_time INTEGER,
      latitude REAL,
      longitude REAL,
      is_screenshot INTEGER NOT NULL DEFAULT 0,
      ocr_text TEXT,
      index_variant TEXT NOT NULL DEFAULT 'clip-only-v1',
      indexed_at INTEGER NOT NULL
    );

    CREATE VIRTUAL TABLE IF NOT EXISTS photo_embeddings USING vec0(
      photo_id INTEGER PRIMARY KEY,
      embedding float[512] distance_metric=cosine
    );
  `);
  await ensurePhotoColumns(db);
  await ensureTextIndex(db);
  return db;
}

export async function upsertPhoto(
  photo: PhotoRecord,
  embedding: Float32Array,
  indexVariant: string,
): Promise<void> {
  const db = await openPhotoDatabase();
  await db.withExclusiveTransactionAsync(async (transaction) => {
    await transaction.runAsync(
      `INSERT INTO photos(
        asset_id, uri, filename, width, height, creation_time, modification_time,
        latitude, longitude, is_screenshot, ocr_text, index_variant, indexed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(asset_id) DO UPDATE SET
        uri = excluded.uri,
        filename = excluded.filename,
        width = excluded.width,
        height = excluded.height,
        creation_time = excluded.creation_time,
        modification_time = excluded.modification_time,
        latitude = excluded.latitude,
        longitude = excluded.longitude,
        is_screenshot = excluded.is_screenshot,
        ocr_text = excluded.ocr_text,
        index_variant = excluded.index_variant,
        indexed_at = excluded.indexed_at`,
      photo.assetId,
      photo.uri,
      photo.filename,
      photo.width,
      photo.height,
      photo.creationTime,
      photo.modificationTime,
      photo.latitude,
      photo.longitude,
      photo.isScreenshot ? 1 : 0,
      photo.ocrText,
      indexVariant,
      Date.now(),
    );
    const row = await transaction.getFirstAsync<{ id: number }>(
      'SELECT id FROM photos WHERE asset_id = ?',
      photo.assetId,
    );
    if (!row) throw new Error(`Could not persist photo ${photo.assetId}`);
    await transaction.runAsync('DELETE FROM photo_embeddings WHERE photo_id = ?', row.id);
    await transaction.runAsync(
      'INSERT INTO photo_embeddings(photo_id, embedding) VALUES (?, ?)',
      row.id,
      vectorBytes(embedding),
    );
  });
}

export async function prepareForModel(modelId: string): Promise<boolean> {
  const db = await openPhotoDatabase();
  let cleared = false;
  await db.withExclusiveTransactionAsync(async (transaction) => {
    const row = await transaction.getFirstAsync<{ value: string }>(
      "SELECT value FROM metadata WHERE key = 'model_id'",
    );
    if (row?.value === modelId) return;
    await transaction.runAsync('DELETE FROM photo_embeddings');
    await transaction.runAsync('DELETE FROM photos');
    await transaction.runAsync(
      `INSERT INTO metadata(key, value) VALUES('model_id', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      modelId,
    );
    await transaction.runAsync(
      `INSERT INTO metadata(key, value) VALUES('index_offset', '0')
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    );
    cleared = true;
  });
  return cleared;
}

export async function searchPhotos(
  embedding: Float32Array,
  limit: number,
  filters: SearchFilters,
  lexicalQuery = '',
): Promise<SearchResult[]> {
  const db = await openPhotoDatabase();
  const overFetch = Math.min(Math.max(limit * 10, 50), 1000);
  const rows = await db.getAllAsync<PhotoRow>(
    `WITH nearest AS (
       SELECT photo_id, distance
       FROM photo_embeddings
       WHERE embedding MATCH ? AND k = ?
     )
     SELECT photos.*, nearest.distance
     FROM nearest
     JOIN photos ON photos.id = nearest.photo_id
     ORDER BY nearest.distance`,
    vectorBytes(embedding),
    overFetch,
  );
  const matchQuery = ftsMatchQuery(lexicalQuery);
  const lexicalRows = matchQuery
    ? await db.getAllAsync<PhotoRow>(
        `SELECT photos.*, 0.7 AS distance
         FROM photo_text
         JOIN photos ON photos.id = photo_text.rowid
         WHERE photo_text MATCH ?
         ORDER BY bm25(photo_text, 2.0, 1.0)
         LIMIT ?`,
        matchQuery,
        Math.min(Math.max(limit * 5, 50), 250),
      )
    : [];
  const candidates = new Map(rows.map((row) => [row.asset_id, row]));
  for (const row of lexicalRows) candidates.set(row.asset_id, candidates.get(row.asset_id) ?? row);

  return [...candidates.values()]
    .filter((row) => matchesFilters(row, filters))
    .map((row) => ({
      assetId: row.asset_id,
      uri: row.uri,
      filename: row.filename,
      width: row.width,
      height: row.height,
      creationTime: row.creation_time,
      modificationTime: row.modification_time,
      latitude: row.latitude,
      longitude: row.longitude,
      isScreenshot: Boolean(row.is_screenshot),
      ocrText: row.ocr_text,
      score: combinedSearchScore(
        1 - row.distance,
        lexicalQuery,
        row.filename,
        row.ocr_text,
      ),
    }))
    .sort((left, right) => right.score - left.score)
    .slice(0, limit);
}

export async function indexedPhotoCount(): Promise<number> {
  const db = await openPhotoDatabase();
  const row = await db.getFirstAsync<{ count: number }>('SELECT COUNT(*) AS count FROM photos');
  return row?.count ?? 0;
}

export async function clearPhotoIndex(): Promise<void> {
  const db = await openPhotoDatabase();
  await db.withExclusiveTransactionAsync(async (transaction) => {
    await transaction.runAsync('DELETE FROM photo_embeddings');
    await transaction.runAsync('DELETE FROM photos');
    await transaction.runAsync(
      `INSERT INTO metadata(key, value) VALUES('index_offset', '0')
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    );
  });
}

export async function knownIndexStates(): Promise<Map<string, KnownIndexState>> {
  const db = await openPhotoDatabase();
  const rows = await db.getAllAsync<{
    asset_id: string;
    modification_time: number | null;
    index_variant: string;
  }>(
    'SELECT asset_id, modification_time, index_variant FROM photos',
  );
  return new Map(
    rows.map((row) => [
      row.asset_id,
      { modificationTime: row.modification_time, indexVariant: row.index_variant },
    ]),
  );
}

export async function removeMissingPhotos(seenAssetIds: Set<string>): Promise<number> {
  const db = await openPhotoDatabase();
  const rows = await db.getAllAsync<{ id: number; asset_id: string }>('SELECT id, asset_id FROM photos');
  const missing = rows.filter((row) => !seenAssetIds.has(row.asset_id));
  if (missing.length === 0) return 0;
  await db.withExclusiveTransactionAsync(async (transaction) => {
    for (const row of missing) {
      await transaction.runAsync('DELETE FROM photo_embeddings WHERE photo_id = ?', row.id);
      await transaction.runAsync('DELETE FROM photos WHERE id = ?', row.id);
    }
  });
  return missing.length;
}

export async function getCheckpoint(): Promise<number> {
  const db = await openPhotoDatabase();
  const row = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM metadata WHERE key = 'index_offset'",
  );
  return Number(row?.value ?? 0);
}

export async function setCheckpoint(offset: number): Promise<void> {
  const db = await openPhotoDatabase();
  await db.runAsync(
    `INSERT INTO metadata(key, value) VALUES('index_offset', ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    String(offset),
  );
}

export async function getMetadataValue(key: string): Promise<string | null> {
  const db = await openPhotoDatabase();
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM metadata WHERE key = ?',
    key,
  );
  return row?.value ?? null;
}

export async function setMetadataValue(key: string, value: string): Promise<void> {
  const db = await openPhotoDatabase();
  await db.runAsync(
    `INSERT INTO metadata(key, value) VALUES(?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    key,
    value,
  );
}

function vectorBytes(vector: Float32Array): Uint8Array {
  return new Uint8Array(vector.buffer, vector.byteOffset, vector.byteLength);
}

async function ensurePhotoColumns(db: SQLite.SQLiteDatabase): Promise<void> {
  const columns = await db.getAllAsync<{ name: string }>('PRAGMA table_info(photos)');
  const names = new Set(columns.map((column) => column.name));
  if (!names.has('ocr_text')) {
    await db.execAsync('ALTER TABLE photos ADD COLUMN ocr_text TEXT');
  }
  if (!names.has('index_variant')) {
    await db.execAsync(
      "ALTER TABLE photos ADD COLUMN index_variant TEXT NOT NULL DEFAULT 'clip-only-v1'",
    );
  }
}

async function ensureTextIndex(db: SQLite.SQLiteDatabase): Promise<void> {
  await db.execAsync(`
    CREATE VIRTUAL TABLE IF NOT EXISTS photo_text USING fts5(
      filename,
      ocr_text,
      content='photos',
      content_rowid='id',
      tokenize='unicode61 remove_diacritics 2'
    );

    CREATE TRIGGER IF NOT EXISTS photos_text_insert AFTER INSERT ON photos BEGIN
      INSERT INTO photo_text(rowid, filename, ocr_text)
      VALUES (new.id, new.filename, new.ocr_text);
    END;

    CREATE TRIGGER IF NOT EXISTS photos_text_delete AFTER DELETE ON photos BEGIN
      INSERT INTO photo_text(photo_text, rowid, filename, ocr_text)
      VALUES ('delete', old.id, old.filename, old.ocr_text);
    END;

    CREATE TRIGGER IF NOT EXISTS photos_text_update AFTER UPDATE ON photos BEGIN
      INSERT INTO photo_text(photo_text, rowid, filename, ocr_text)
      VALUES ('delete', old.id, old.filename, old.ocr_text);
      INSERT INTO photo_text(rowid, filename, ocr_text)
      VALUES (new.id, new.filename, new.ocr_text);
    END;
  `);
  const schemaVersion = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM metadata WHERE key = 'photo_text_schema'",
  );
  if (schemaVersion?.value === '1') return;
  await db.execAsync("INSERT INTO photo_text(photo_text) VALUES('rebuild')");
  await db.runAsync(
    `INSERT INTO metadata(key, value) VALUES('photo_text_schema', '1')
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  );
}

function matchesFilters(row: PhotoRow, filters: SearchFilters): boolean {
  if (filters.screenshotsOnly && !row.is_screenshot) return false;
  if (filters.capturedAfter && (!row.creation_time || row.creation_time < filters.capturedAfter)) {
    return false;
  }
  if (filters.capturedBefore && (!row.creation_time || row.creation_time >= filters.capturedBefore)) {
    return false;
  }
  return true;
}
