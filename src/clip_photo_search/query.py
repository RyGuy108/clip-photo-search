from __future__ import annotations

from dataclasses import dataclass, replace
from datetime import date
import re

from clip_photo_search.models import SearchFilters


FILTER_PATTERN = re.compile(r"\b(after|before|year|type):([^\s]+)", re.IGNORECASE)
YEAR_PHRASE_PATTERN = re.compile(r"\b(?:from|in|during)\s+((?:19|20)\d{2})\b", re.IGNORECASE)
SCREENSHOT_PATTERN = re.compile(r"\bscreen[ -]?shots?\b", re.IGNORECASE)


@dataclass(frozen=True, slots=True)
class ParsedQuery:
    text: str
    filters: SearchFilters


def parse_query(text: str, base_filters: SearchFilters | None = None) -> ParsedQuery:
    filters = base_filters or SearchFilters()
    remaining = text

    for match in list(FILTER_PATTERN.finditer(text)):
        key, value = match.group(1).lower(), match.group(2)
        if key == "after":
            filters = replace(filters, captured_after=_parse_date(value))
        elif key == "before":
            filters = replace(filters, captured_before=_parse_date(value))
        elif key == "year":
            filters = _with_year(filters, int(value))
        elif key == "type" and value.lower() in {"screenshot", "screenshots"}:
            filters = replace(filters, screenshot_only=True)
        remaining = remaining.replace(match.group(0), " ")

    year_phrase = YEAR_PHRASE_PATTERN.search(remaining)
    if year_phrase:
        filters = _with_year(filters, int(year_phrase.group(1)))
        remaining = remaining.replace(year_phrase.group(0), " ")

    if SCREENSHOT_PATTERN.search(remaining):
        filters = replace(filters, screenshot_only=True)
        remaining = SCREENSHOT_PATTERN.sub(" ", remaining)

    clean_text = " ".join(remaining.split())
    return ParsedQuery(text=clean_text or "a photo", filters=filters)


def _parse_date(value: str) -> str:
    return date.fromisoformat(value).isoformat()


def _with_year(filters: SearchFilters, year: int) -> SearchFilters:
    if not 1900 <= year <= 2100:
        raise ValueError(f"Unsupported year: {year}")
    return replace(
        filters,
        captured_after=f"{year:04d}-01-01",
        captured_before=f"{year + 1:04d}-01-01",
    )
