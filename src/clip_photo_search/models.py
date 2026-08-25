from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Sequence


Vector = Sequence[float]


@dataclass(frozen=True, slots=True)
class PhotoMetadata:
    width: int | None = None
    height: int | None = None
    captured_at: str | None = None
    modified_at: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    is_screenshot: bool = False
    ocr_text: str | None = None


@dataclass(frozen=True, slots=True)
class PhotoEmbedding:
    source_path: Path
    root_path: Path
    fingerprint: str
    embedding: Vector
    width: int | None = None
    height: int | None = None
    captured_at: str | None = None
    modified_at: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    is_screenshot: bool = False
    ocr_text: str | None = None


@dataclass(frozen=True, slots=True)
class SearchFilters:
    captured_after: str | None = None
    captured_before: str | None = None
    screenshot_only: bool = False
    latitude: float | None = None
    longitude: float | None = None
    radius_km: float | None = None

    def __post_init__(self) -> None:
        for label, value in (
            ("captured_after", self.captured_after),
            ("captured_before", self.captured_before),
        ):
            if value is not None:
                try:
                    date.fromisoformat(value)
                except ValueError as error:
                    raise ValueError(f"{label} must use YYYY-MM-DD") from error
        if (self.latitude is None) != (self.longitude is None):
            raise ValueError("latitude and longitude must be provided together")
        if self.latitude is not None and not -90 <= self.latitude <= 90:
            raise ValueError("latitude must be between -90 and 90")
        if self.longitude is not None and not -180 <= self.longitude <= 180:
            raise ValueError("longitude must be between -180 and 180")
        if self.radius_km is not None:
            if self.latitude is None:
                raise ValueError("radius_km requires latitude and longitude")
            if self.radius_km <= 0:
                raise ValueError("radius_km must be positive")


@dataclass(frozen=True, slots=True)
class SearchResult:
    source_path: Path
    score: float
    width: int | None = None
    height: int | None = None
    captured_at: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    is_screenshot: bool = False


@dataclass(frozen=True, slots=True)
class IndexStats:
    discovered: int
    added: int
    updated: int
    unchanged: int
    removed: int
    failed: int
    elapsed_seconds: float
    errors: tuple[str, ...] = ()

    @property
    def indexed(self) -> int:
        return self.added + self.updated


@dataclass(frozen=True, slots=True)
class LibraryStats:
    photo_count: int
    model_id: str | None
    database_bytes: int
