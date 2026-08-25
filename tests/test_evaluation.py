from __future__ import annotations

from pathlib import Path
import unittest

from clip_photo_search.evaluation import EvaluationCase, evaluate
from clip_photo_search.models import SearchResult


class FakeSearcher:
    def search(self, text: str, limit: int = 20) -> list[SearchResult]:
        return [
            SearchResult(Path("photos/cat.jpg"), 0.8),
            SearchResult(Path("photos/dog.jpg"), 0.7),
        ][:limit]


class EvaluationTests(unittest.TestCase):
    def test_computes_recall_and_reciprocal_rank(self) -> None:
        report = evaluate(
            FakeSearcher(),
            [
                EvaluationCase("dog", ("dog.jpg",)),
                EvaluationCase("bird", ("bird.jpg",)),
            ],
            k=2,
        )

        self.assertEqual(report.recall_at_k, 0.5)
        self.assertEqual(report.mean_reciprocal_rank, 0.25)
        self.assertEqual(report.cases[0].first_relevant_rank, 2)


if __name__ == "__main__":
    unittest.main()
