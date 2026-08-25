from __future__ import annotations

import unittest

from clip_photo_search.models import SearchFilters
from clip_photo_search.query import parse_query


class QueryParserTests(unittest.TestCase):
    def test_extracts_year_and_screenshot_filters(self) -> None:
        parsed = parse_query("flight screenshots from 2025")

        self.assertEqual(parsed.text, "flight")
        self.assertTrue(parsed.filters.screenshot_only)
        self.assertEqual(parsed.filters.captured_after, "2025-01-01")
        self.assertEqual(parsed.filters.captured_before, "2026-01-01")

    def test_preserves_explicit_filters(self) -> None:
        parsed = parse_query(
            "red car",
            SearchFilters(captured_after="2024-01-01", screenshot_only=True),
        )

        self.assertEqual(parsed.text, "red car")
        self.assertEqual(parsed.filters.captured_after, "2024-01-01")
        self.assertTrue(parsed.filters.screenshot_only)

    def test_rejects_invalid_base_date_filter(self) -> None:
        with self.assertRaisesRegex(ValueError, "captured_after must use YYYY-MM-DD"):
            SearchFilters(captured_after="last Tuesday")


if __name__ == "__main__":
    unittest.main()
