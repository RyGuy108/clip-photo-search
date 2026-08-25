from __future__ import annotations

from contextlib import closing
from math import asin, cos, radians, sin, sqrt
from pathlib import Path
import re
import sqlite3
import struct
from typing import Iterable

from clip_photo_search.models import (
    LibraryStats,
    PhotoEmbedding,
    SearchFilters,
    SearchResult,
    Vector,
)
from clip_photo_search.vectors import dot_product, normalize_vector


class VectorStore:
    """SQLite metadata store with exact vector ranking.

    Embeddings are persisted as little-endian float32 values. Exact search is a
    deliberate MVP choice: it is simple, deterministic, and fast enough for a
    normal personal photo collection when NumPy is available.
    """

    def __init__(self, database_path: Path):
        self.database_path = database_path.expanduser().resolve()
        self.database_path.parent.mkdir(parents=True, exist_ok=True)
        self._initialize()

    def _connect(self) -> sqlite3.Connection:
        connection = sqlite3.connect(self.database_path, timeout=30)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA journal_mode = WAL")
        connection.execute("PRAGMA foreign_keys = ON")
        return connection

    def _initialize(self) -> None:
        with closing(self._connect()) as connection, connection:
            connection.executescript(
                """
                CREATE TABLE IF NOT EXISTS metadata (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS photos (
                    source_path TEXT PRIMARY KEY,
                    root_path TEXT NOT NULL,
                    fingerprint TEXT NOT NULL,
                    width INTEGER,
                    height INTEGER,
                    captured_at TEXT,
                    modified_at TEXT,
                    latitude REAL,
                    longitude REAL,
                    is_screenshot INTEGER NOT NULL DEFAULT 0,
                    ocr_text TEXT,
                    embedding_dim INTEGER NOT NULL,
                    embedding BLOB NOT NULL,
                    indexed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
                );

                CREATE INDEX IF NOT EXISTS photos_root_path_idx
                    ON photos(root_path);
                """
            )
            self._ensure_photo_columns(connection)

    def _ensure_photo_columns(self, connection: sqlite3.Connection) -> None:
        existing = {
            str(row["name"])
            for row in connection.execute("PRAGMA table_info(photos)").fetchall()
        }
        migrations = {
            "captured_at": "TEXT",
            "modified_at": "TEXT",
            "latitude": "REAL",
            "longitude": "REAL",
            "is_screenshot": "INTEGER NOT NULL DEFAULT 0",
            "ocr_text": "TEXT",
        }
        for column, column_type in migrations.items():
            if column not in existing:
                connection.execute(f"ALTER TABLE photos ADD COLUMN {column} {column_type}")

    def prepare_for_model(self, model_id: str) -> int:
        """Clear incompatible embeddings if the configured model changed."""
        with closing(self._connect()) as connection, connection:
            row = connection.execute(
                "SELECT value FROM metadata WHERE key = 'model_id'"
            ).fetchone()
            previous_model = row["value"] if row else None
            if previous_model == model_id:
                return 0

            removed = connection.execute("SELECT COUNT(*) AS count FROM photos").fetchone()["count"]
            connection.execute("DELETE FROM photos")
            connection.execute(
                """
                INSERT INTO metadata(key, value) VALUES('model_id', ?)
                ON CONFLICT(key) DO UPDATE SET value = excluded.value
                """,
                (model_id,),
            )
            return int(removed)

    def model_id(self) -> str | None:
        with closing(self._connect()) as connection:
            row = connection.execute(
                "SELECT value FROM metadata WHERE key = 'model_id'"
            ).fetchone()
            return str(row["value"]) if row else None

    def states_for_root(self, root_path: Path) -> dict[Path, str]:
        root = str(root_path.expanduser().resolve())
        with closing(self._connect()) as connection:
            rows = connection.execute(
                "SELECT source_path, fingerprint FROM photos WHERE root_path = ?",
                (root,),
            ).fetchall()
        return {Path(row["source_path"]): str(row["fingerprint"]) for row in rows}

    def upsert_many(self, photos: Iterable[PhotoEmbedding]) -> None:
        rows = []
        for photo in photos:
            embedding = normalize_vector(photo.embedding)
            rows.append(
                (
                    str(photo.source_path.resolve()),
                    str(photo.root_path.resolve()),
                    photo.fingerprint,
                    photo.width,
                    photo.height,
                    photo.captured_at,
                    photo.modified_at,
                    photo.latitude,
                    photo.longitude,
                    int(photo.is_screenshot),
                    photo.ocr_text,
                    len(embedding),
                    _pack_vector(embedding),
                )
            )

        if not rows:
            return

        with closing(self._connect()) as connection, connection:
            connection.executemany(
                """
                INSERT INTO photos(
                    source_path, root_path, fingerprint, width, height,
                    captured_at, modified_at, latitude, longitude,
                    is_screenshot, ocr_text,
                    embedding_dim, embedding
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(source_path) DO UPDATE SET
                    root_path = excluded.root_path,
                    fingerprint = excluded.fingerprint,
                    width = excluded.width,
                    height = excluded.height,
                    captured_at = excluded.captured_at,
                    modified_at = excluded.modified_at,
                    latitude = excluded.latitude,
                    longitude = excluded.longitude,
                    is_screenshot = excluded.is_screenshot,
                    ocr_text = excluded.ocr_text,
                    embedding_dim = excluded.embedding_dim,
                    embedding = excluded.embedding,
                    indexed_at = CURRENT_TIMESTAMP
                """,
                rows,
            )

    def delete_missing(self, root_path: Path, seen_paths: set[Path]) -> int:
        root = root_path.expanduser().resolve()
        known = self.states_for_root(root)
        missing = [(str(path),) for path in known if path not in seen_paths]
        if not missing:
            return 0
        with closing(self._connect()) as connection, connection:
            connection.executemany("DELETE FROM photos WHERE source_path = ?", missing)
        return len(missing)

    def search(
        self,
        query_embedding: Vector,
        limit: int = 20,
        filters: SearchFilters | None = None,
        lexical_query: str | None = None,
    ) -> list[SearchResult]:
        if limit <= 0:
            return []

        query = normalize_vector(query_embedding)
        active_filters = filters or SearchFilters()
        conditions = ["embedding_dim = ?"]
        parameters: list[object] = [len(query)]
        if active_filters.captured_after:
            conditions.append("captured_at >= ?")
            parameters.append(active_filters.captured_after)
        if active_filters.captured_before:
            conditions.append("captured_at < ?")
            parameters.append(active_filters.captured_before)
        if active_filters.screenshot_only:
            conditions.append("is_screenshot = 1")
        if active_filters.latitude is not None and active_filters.longitude is not None:
            conditions.extend(["latitude IS NOT NULL", "longitude IS NOT NULL"])

        sql = f"""
            SELECT source_path, width, height, captured_at, latitude, longitude,
                   is_screenshot, ocr_text, embedding_dim, embedding
            FROM photos
            WHERE {' AND '.join(conditions)}
        """
        with closing(self._connect()) as connection:
            rows = connection.execute(sql, parameters).fetchall()

        if (
            active_filters.latitude is not None
            and active_filters.longitude is not None
            and active_filters.radius_km is not None
        ):
            rows = [
                row
                for row in rows
                if _distance_km(
                    active_filters.latitude,
                    active_filters.longitude,
                    float(row["latitude"]),
                    float(row["longitude"]),
                )
                <= active_filters.radius_km
            ]

        if not rows:
            return []

        scores = _rank_rows(rows, query, limit, lexical_query)
        return [
            SearchResult(
                source_path=Path(rows[index]["source_path"]),
                score=float(score),
                width=rows[index]["width"],
                height=rows[index]["height"],
                captured_at=rows[index]["captured_at"],
                latitude=rows[index]["latitude"],
                longitude=rows[index]["longitude"],
                is_screenshot=bool(rows[index]["is_screenshot"]),
            )
            for index, score in scores
        ]

    def stats(self) -> LibraryStats:
        with closing(self._connect()) as connection:
            count = int(connection.execute("SELECT COUNT(*) AS count FROM photos").fetchone()["count"])
        database_bytes = self.database_path.stat().st_size if self.database_path.exists() else 0
        return LibraryStats(count, self.model_id(), database_bytes)


def _pack_vector(vector: tuple[float, ...]) -> bytes:
    return struct.pack(f"<{len(vector)}f", *vector)


def _unpack_vector(blob: bytes, dimension: int) -> tuple[float, ...]:
    return struct.unpack(f"<{dimension}f", blob)


def _rank_rows(
    rows: list[sqlite3.Row],
    query: tuple[float, ...],
    limit: int,
    lexical_query: str | None,
) -> list[tuple[int, float]]:
    """Use NumPy when installed, with a dependency-free fallback for tests."""
    try:
        import numpy as np
    except ImportError:
        ranked = [
            (index, dot_product(_unpack_vector(row["embedding"], row["embedding_dim"]), query))
            for index, row in enumerate(rows)
        ]
        boosted = [
            (index, score + _lexical_boost(rows[index], lexical_query))
            for index, score in ranked
        ]
        return sorted(boosted, key=lambda item: item[1], reverse=True)[:limit]

    matrix = np.frombuffer(b"".join(row["embedding"] for row in rows), dtype="<f4")
    matrix = matrix.reshape(len(rows), len(query))
    query_array = np.asarray(query, dtype=np.float32)
    all_scores = matrix @ query_array
    if lexical_query:
        all_scores += np.asarray(
            [_lexical_boost(row, lexical_query) for row in rows], dtype=np.float32
        )
    result_count = min(limit, len(rows))
    if result_count == len(rows):
        indices = np.argsort(all_scores)[::-1]
    else:
        candidate_indices = np.argpartition(all_scores, -result_count)[-result_count:]
        indices = candidate_indices[np.argsort(all_scores[candidate_indices])[::-1]]
    return [(int(index), float(all_scores[index])) for index in indices]


def _lexical_boost(row: sqlite3.Row, query: str | None) -> float:
    if not query:
        return 0.0
    tokens = {token for token in re.findall(r"[a-z0-9]+", query.lower()) if len(token) > 1}
    if not tokens:
        return 0.0
    searchable = f"{Path(row['source_path']).stem} {row['ocr_text'] or ''}".lower()
    matches = sum(1 for token in tokens if token in searchable)
    return 0.08 * matches / len(tokens)


def _distance_km(
    latitude_a: float, longitude_a: float, latitude_b: float, longitude_b: float
) -> float:
    earth_radius_km = 6371.0088
    lat_a, lon_a, lat_b, lon_b = map(
        radians, (latitude_a, longitude_a, latitude_b, longitude_b)
    )
    delta_lat = lat_b - lat_a
    delta_lon = lon_b - lon_a
    value = sin(delta_lat / 2) ** 2 + cos(lat_a) * cos(lat_b) * sin(delta_lon / 2) ** 2
    return 2 * earth_radius_km * asin(sqrt(value))
