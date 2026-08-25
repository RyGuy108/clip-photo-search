from __future__ import annotations

from collections.abc import Callable, Sequence
from pathlib import Path
from time import perf_counter

from clip_photo_search.embedder import Embedder
from clip_photo_search.metadata import PhotoMetadataExtractor
from clip_photo_search.models import IndexStats, PhotoEmbedding, Vector
from clip_photo_search.store import VectorStore


SUPPORTED_EXTENSIONS = {
    ".avif",
    ".bmp",
    ".gif",
    ".heic",
    ".heif",
    ".jpeg",
    ".jpg",
    ".png",
    ".tif",
    ".tiff",
    ".webp",
}

ProgressCallback = Callable[[int, int, Path, int], None]


class PhotoIndexer:
    def __init__(
        self,
        store: VectorStore,
        embedder: Embedder,
        batch_size: int = 16,
        metadata_extractor: PhotoMetadataExtractor | None = None,
    ):
        self.store = store
        self.embedder = embedder
        self.batch_size = max(1, batch_size)
        self.metadata_extractor = metadata_extractor or PhotoMetadataExtractor()

    def index_folder(
        self, folder: Path, progress: ProgressCallback | None = None
    ) -> IndexStats:
        started_at = perf_counter()
        root = folder.expanduser().resolve()
        if not root.is_dir():
            raise ValueError(f"Photo folder does not exist: {root}")

        self.store.prepare_for_model(self.embedder.model_id)
        known_states = self.store.states_for_root(root)
        files = _discover_images(root)
        seen_paths = set(files)

        unchanged = 0
        pending: list[tuple[Path, str, bool]] = []
        for path in files:
            fingerprint = _fingerprint(path, self.metadata_extractor.signature)
            previous = known_states.get(path)
            if previous == fingerprint:
                unchanged += 1
            else:
                pending.append((path, fingerprint, previous is not None))

        added = 0
        updated = 0
        errors: list[str] = []
        processed = unchanged

        for offset in range(0, len(pending), self.batch_size):
            batch = pending[offset : offset + self.batch_size]
            embeddings, batch_errors = self._embed_with_recovery([item[0] for item in batch])
            errors.extend(batch_errors)
            records: list[PhotoEmbedding] = []

            for path, fingerprint, existed in batch:
                embedding = embeddings.get(path)
                if embedding is not None:
                    try:
                        metadata = self.metadata_extractor.extract(path)
                        records.append(
                            PhotoEmbedding(
                                source_path=path,
                                root_path=root,
                                fingerprint=fingerprint,
                                embedding=embedding,
                                width=metadata.width,
                                height=metadata.height,
                                captured_at=metadata.captured_at,
                                modified_at=metadata.modified_at,
                                latitude=metadata.latitude,
                                longitude=metadata.longitude,
                                is_screenshot=metadata.is_screenshot,
                                ocr_text=metadata.ocr_text,
                            )
                        )
                        if existed:
                            updated += 1
                        else:
                            added += 1
                    except Exception as error:
                        errors.append(f"{path}: {error}")

                processed += 1
                if progress:
                    progress(processed, len(files), path, len(errors))

            self.store.upsert_many(records)

        removed = self.store.delete_missing(root, seen_paths)
        return IndexStats(
            discovered=len(files),
            added=added,
            updated=updated,
            unchanged=unchanged,
            removed=removed,
            failed=len(errors),
            elapsed_seconds=perf_counter() - started_at,
            errors=tuple(errors[:100]),
        )

    def _embed_with_recovery(self, paths: Sequence[Path]) -> tuple[dict[Path, Vector], list[str]]:
        try:
            vectors = self.embedder.embed_images(paths)
            if len(vectors) != len(paths):
                raise RuntimeError("The model returned an unexpected number of embeddings")
            return dict(zip(paths, vectors, strict=True)), []
        except Exception as batch_error:
            if len(paths) == 1:
                return {}, [f"{paths[0]}: {batch_error}"]

        recovered: dict[Path, Vector] = {}
        errors: list[str] = []
        for path in paths:
            try:
                vectors = self.embedder.embed_images([path])
                if len(vectors) != 1:
                    raise RuntimeError("The model returned an unexpected number of embeddings")
                recovered[path] = vectors[0]
            except Exception as error:
                errors.append(f"{path}: {error}")
        return recovered, errors


def _discover_images(root: Path) -> list[Path]:
    return sorted(
        path.resolve()
        for path in root.rglob("*")
        if path.is_file() and path.suffix.lower() in SUPPORTED_EXTENSIONS
    )


def _fingerprint(path: Path, pipeline_signature: str) -> str:
    stat = path.stat()
    return f"{stat.st_size}:{stat.st_mtime_ns}:{pipeline_signature}"
