from __future__ import annotations

from pathlib import Path

from clip_photo_search.config import Settings
from clip_photo_search.embedder import Embedder, OpenClipEmbedder
from clip_photo_search.indexer import PhotoIndexer, ProgressCallback
from clip_photo_search.metadata import PhotoMetadataExtractor
from clip_photo_search.models import IndexStats, LibraryStats, SearchFilters, SearchResult
from clip_photo_search.query import parse_query
from clip_photo_search.store import VectorStore


class PhotoSearchService:
    def __init__(
        self,
        store: VectorStore,
        embedder: Embedder,
        batch_size: int = 16,
        metadata_extractor: PhotoMetadataExtractor | None = None,
    ):
        self.store = store
        self.embedder = embedder
        # A text vector is only meaningful against images created by the exact
        # same model and checkpoint. Never allow a stale index to be searched.
        self.store.prepare_for_model(embedder.model_id)
        self.indexer = PhotoIndexer(store, embedder, batch_size, metadata_extractor)

    def index_folder(
        self, folder: Path, progress: ProgressCallback | None = None
    ) -> IndexStats:
        return self.indexer.index_folder(folder, progress)

    def search(
        self, text: str, limit: int = 20, filters: SearchFilters | None = None
    ) -> list[SearchResult]:
        parsed = parse_query(text, filters)
        query_embedding = self.embedder.embed_text(parsed.text)
        return self.store.search(
            query_embedding,
            limit,
            filters=parsed.filters,
            lexical_query=parsed.text,
        )

    def stats(self) -> LibraryStats:
        return self.store.stats()


def create_service(settings: Settings) -> PhotoSearchService:
    store = VectorStore(settings.database_path)
    embedder = OpenClipEmbedder(settings)
    metadata_extractor = PhotoMetadataExtractor(enable_ocr=settings.enable_ocr)
    return PhotoSearchService(store, embedder, settings.batch_size, metadata_extractor)
