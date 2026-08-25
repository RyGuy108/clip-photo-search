from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
import re
from typing import Any

from clip_photo_search.models import PhotoMetadata


SCREENSHOT_PATTERN = re.compile(r"(?:screen[ _-]?shot|screenshot)", re.IGNORECASE)


class PhotoMetadataExtractor:
    """Read portable metadata, with OCR available as an explicit opt-in."""

    def __init__(self, enable_ocr: bool = False):
        self.enable_ocr = enable_ocr
        self.signature = f"metadata-v2:ocr={int(enable_ocr)}"

    def extract(self, path: Path) -> PhotoMetadata:
        stat = path.stat()
        modified_at = datetime.fromtimestamp(stat.st_mtime, tz=timezone.utc).isoformat()
        width: int | None = None
        height: int | None = None
        captured_at: str | None = None
        latitude: float | None = None
        longitude: float | None = None
        ocr_text: str | None = None

        try:
            from PIL import ExifTags, Image

            with Image.open(path) as image:
                width, height = image.size
                exif = image.getexif()
                captured_at = _capture_time(exif)
                latitude, longitude = _gps_coordinates(exif, ExifTags)
                if self.enable_ocr:
                    ocr_text = _read_ocr(image)
        except ImportError:
            pass
        except RuntimeError:
            raise
        except Exception:
            # Search should still work when a decoder cannot expose metadata.
            pass

        return PhotoMetadata(
            width=width,
            height=height,
            captured_at=captured_at or modified_at,
            modified_at=modified_at,
            latitude=latitude,
            longitude=longitude,
            is_screenshot=bool(SCREENSHOT_PATTERN.search(path.name)),
            ocr_text=ocr_text,
        )


def _capture_time(exif: Any) -> str | None:
    for tag in (36867, 36868, 306):  # DateTimeOriginal, DateTimeDigitized, DateTime
        raw_value = exif.get(tag)
        if not raw_value:
            continue
        try:
            return datetime.strptime(str(raw_value), "%Y:%m:%d %H:%M:%S").isoformat()
        except ValueError:
            continue
    return None


def _gps_coordinates(exif: Any, exif_tags: Any) -> tuple[float | None, float | None]:
    try:
        gps = exif.get_ifd(exif_tags.IFD.GPSInfo)
    except Exception:
        gps = None
    if not gps:
        return None, None
    try:
        latitude = _degrees(gps[2]) * (-1 if str(gps[1]).upper() == "S" else 1)
        longitude = _degrees(gps[4]) * (-1 if str(gps[3]).upper() == "W" else 1)
        return latitude, longitude
    except (KeyError, TypeError, ValueError, ZeroDivisionError):
        return None, None


def _degrees(value: Any) -> float:
    degrees, minutes, seconds = value
    return float(degrees) + float(minutes) / 60 + float(seconds) / 3600


def _read_ocr(image: Any) -> str | None:
    try:
        import pytesseract
    except ImportError as error:
        raise RuntimeError(
            "OCR was enabled but pytesseract is not installed. Install the `ocr` project extra."
        ) from error
    text = pytesseract.image_to_string(image).strip()
    return text or None
