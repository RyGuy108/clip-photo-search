from __future__ import annotations

from dataclasses import dataclass, replace
import os
from pathlib import Path


@dataclass(frozen=True, slots=True)
class Settings:
    """Runtime settings shared by the command line and web app."""

    data_dir: Path
    model_name: str = "MobileCLIP2-S0"
    pretrained: str = "dfndr2b"
    device: str = "auto"
    batch_size: int = 16
    enable_ocr: bool = False

    @property
    def database_path(self) -> Path:
        return self.data_dir / "index.sqlite3"

    @property
    def model_cache_dir(self) -> Path:
        return self.data_dir / "models"

    @property
    def model_id(self) -> str:
        return f"{self.model_name}:{self.pretrained}"

    @property
    def pipeline_signature(self) -> str:
        return f"metadata-v2:ocr={int(self.enable_ocr)}"

    def with_overrides(self, **changes: object) -> "Settings":
        return replace(self, **{key: value for key, value in changes.items() if value is not None})

    @classmethod
    def from_env(cls) -> "Settings":
        default_data_dir = Path.home() / ".clip-photo-search"
        batch_size = max(1, int(os.getenv("CLIP_PHOTO_SEARCH_BATCH_SIZE", "16")))
        return cls(
            data_dir=Path(os.getenv("CLIP_PHOTO_SEARCH_HOME", default_data_dir)).expanduser(),
            model_name=os.getenv("CLIP_PHOTO_SEARCH_MODEL", "MobileCLIP2-S0"),
            pretrained=os.getenv("CLIP_PHOTO_SEARCH_PRETRAINED", "dfndr2b"),
            device=os.getenv("CLIP_PHOTO_SEARCH_DEVICE", "auto"),
            batch_size=batch_size,
            enable_ocr=os.getenv("CLIP_PHOTO_SEARCH_OCR", "").lower() in {"1", "true", "yes"},
        )
