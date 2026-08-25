from __future__ import annotations

from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from clip_photo_search.models import PhotoEmbedding, SearchFilters
from clip_photo_search.store import VectorStore


class VectorStoreTests(unittest.TestCase):
    def test_search_ranks_normalized_dot_products(self) -> None:
        with TemporaryDirectory() as temporary_directory:
            root = Path(temporary_directory)
            store = VectorStore(root / "index.sqlite3")
            store.prepare_for_model("fake:v1")
            store.upsert_many(
                [
                    PhotoEmbedding(root / "dog.jpg", root, "1", (1.0, 0.0)),
                    PhotoEmbedding(root / "mixed.jpg", root, "1", (0.8, 0.2)),
                    PhotoEmbedding(root / "cat.jpg", root, "1", (0.0, 1.0)),
                ]
            )

            results = store.search((1.0, 0.0), limit=2)

            self.assertEqual([result.source_path.name for result in results], ["dog.jpg", "mixed.jpg"])
            self.assertAlmostEqual(results[0].score, 1.0)

    def test_model_change_clears_incompatible_embeddings(self) -> None:
        with TemporaryDirectory() as temporary_directory:
            root = Path(temporary_directory)
            store = VectorStore(root / "index.sqlite3")
            store.prepare_for_model("fake:v1")
            store.upsert_many([PhotoEmbedding(root / "one.jpg", root, "1", (1.0, 0.0))])

            removed = store.prepare_for_model("fake:v2")

            self.assertEqual(removed, 1)
            self.assertEqual(store.stats().photo_count, 0)
            self.assertEqual(store.model_id(), "fake:v2")

    def test_search_applies_date_and_screenshot_filters(self) -> None:
        with TemporaryDirectory() as temporary_directory:
            root = Path(temporary_directory)
            store = VectorStore(root / "index.sqlite3")
            store.prepare_for_model("fake:v1")
            store.upsert_many(
                [
                    PhotoEmbedding(
                        root / "Screenshot dog.png",
                        root,
                        "1",
                        (1.0, 0.0),
                        captured_at="2025-06-01T12:00:00",
                        is_screenshot=True,
                    ),
                    PhotoEmbedding(
                        root / "dog.jpg",
                        root,
                        "1",
                        (1.0, 0.0),
                        captured_at="2024-06-01T12:00:00",
                    ),
                ]
            )

            results = store.search(
                (1.0, 0.0),
                filters=SearchFilters(
                    captured_after="2025-01-01", screenshot_only=True
                ),
            )

            self.assertEqual(
                [result.source_path.name for result in results],
                ["Screenshot dog.png"],
            )


if __name__ == "__main__":
    unittest.main()
