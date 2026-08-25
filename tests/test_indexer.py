from __future__ import annotations

import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from clip_photo_search.indexer import PhotoIndexer
from clip_photo_search.models import Vector
from clip_photo_search.store import VectorStore


class FakeEmbedder:
    model_id = "fake:v1"

    def embed_images(self, paths: list[Path]) -> list[Vector]:
        vectors = {
            "dog.jpg": (1.0, 0.0),
            "cat.png": (0.0, 1.0),
        }
        return [vectors[path.name] for path in paths]

    def embed_text(self, text: str) -> Vector:
        return (1.0, 0.0) if "dog" in text else (0.0, 1.0)


class PhotoIndexerTests(unittest.TestCase):
    def test_index_is_incremental_and_removes_deleted_files(self) -> None:
        with TemporaryDirectory() as temporary_directory:
            root = Path(temporary_directory)
            photo_folder = root / "photos"
            photo_folder.mkdir()
            dog = photo_folder / "dog.jpg"
            cat = photo_folder / "cat.png"
            dog.write_bytes(b"dog")
            cat.write_bytes(b"cat")

            store = VectorStore(root / "index.sqlite3")
            indexer = PhotoIndexer(store, FakeEmbedder(), batch_size=2)

            first = indexer.index_folder(photo_folder)
            second = indexer.index_folder(photo_folder)
            dog.write_bytes(b"a changed dog")
            os.utime(dog, None)
            cat.unlink()
            third = indexer.index_folder(photo_folder)

            self.assertEqual((first.added, first.updated, first.unchanged), (2, 0, 0))
            self.assertEqual((second.added, second.updated, second.unchanged), (0, 0, 2))
            self.assertEqual((third.added, third.updated, third.removed), (0, 1, 1))
            self.assertEqual(store.stats().photo_count, 1)

    def test_non_image_files_are_ignored(self) -> None:
        with TemporaryDirectory() as temporary_directory:
            root = Path(temporary_directory)
            photo_folder = root / "photos"
            photo_folder.mkdir()
            (photo_folder / "notes.txt").write_text("not a photo")

            stats = PhotoIndexer(
                VectorStore(root / "index.sqlite3"), FakeEmbedder()
            ).index_folder(photo_folder)

            self.assertEqual(stats.discovered, 0)
            self.assertEqual(stats.indexed, 0)


if __name__ == "__main__":
    unittest.main()

